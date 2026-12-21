import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';
import * as api from '../api/client';
import { isRetryableAssistantError } from '../hooks/useAssistantThread';
import { AssistantFailure, AssistantMetadata } from './AssistantFeedback';
import { Card } from './ui';

export function ClinicalSummaryPanel({patientId,title,auto=false,extraAction}: {
  patientId:string; title:string; auto?:boolean; extraAction?:React.ReactNode;
}) {
  const {t,i18n} = useTranslation();
  const language = i18n.language.startsWith('ar') ? 'ar' : 'en';
  const [summary,setSummary] = useState<api.ClinicalSummary | null>(null);
  const [error,setError] = useState<{retryable:boolean} | null>(null);
  const [busy,setBusy] = useState(false);
  const running = useRef<symbol | null>(null);

  const generate = useCallback(async () => {
    if (!patientId || running.current) return;
    const ticket = Symbol();
    running.current = ticket;
    setBusy(true);
    setError(null);
    try {
      const reply = await api.clinicalSummary(patientId, language);
      if (running.current === ticket) setSummary(reply);
    } catch (failure) {
      if (running.current === ticket) {
        const retryable = isRetryableAssistantError(failure);
        if (!retryable) setSummary(null);
        setError({retryable});
      }
    } finally {
      if (running.current === ticket) {
        running.current = null;
        setBusy(false);
      }
    }
  }, [patientId,language]);

  useEffect(() => {
    setBusy(false);
    setSummary(null);
    setError(null);
    if (auto) void generate();
    return () => { running.current = null; };
  }, [auto,generate]);

  const issue = error ? t(error.retryable?'assistantTemporarilyUnavailable':'assistantRequestRejected') : summary?.error;
  const retryable = error ? error.retryable : summary?.retryable;
  return <Card title={title} action={<>
    {!auto && <button type="button" className="btn sm primary" disabled={busy || !patientId} onClick={()=>void generate()}>
      <Sparkles size={14}/> {t('generate')}
    </button>}
    {extraAction}
  </>}>
    {busy && <p role="status">{t('assistantWorking')}</p>}
    {!busy && !summary && !issue && !auto && <p className="muted">{t('assistantSummaryPrompt')}</p>}
    {summary && <>
      {summary.text && <p style={{whiteSpace:'pre-wrap'}} dir="auto">{summary.text}</p>}
      <AssistantMetadata reply={{...summary, disclaimer:summary.disclaimer || t('aiDisclaimer')}} clinical/>
    </>}
    {issue && <AssistantFailure message={issue} retry={retryable ? ()=>void generate() : undefined} busy={busy}/>}
  </Card>;
}
