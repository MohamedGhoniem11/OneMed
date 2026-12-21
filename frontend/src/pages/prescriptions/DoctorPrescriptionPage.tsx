import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import * as api from '../../api/client';
import type { Prescription } from '../../types';
import { Card, Empty, PageHead, StatusBadge, Tabs } from '../../components/ui';
import { ManualPrescriptionForm } from './ManualPrescriptionForm';
import { PrescriptionExtractionReview } from './PrescriptionExtractionReview';
import type { FormState, Recipient, RecipientState } from './PrescriptionFields';

type Tab = 'list' | 'manual' | 'review';
const clearForm: FormState = { dirty: false, busy: false };

function mergeRows(a: Prescription[], b: Prescription[]) {
  const ids = new Set(a.map((rx) => rx.id));
  return [...a, ...b.filter((rx) => !ids.has(rx.id))];
}

function PrescriptionCards({ rows }: { rows: Prescription[] }) {
  const { t, i18n } = useTranslation();
  const dateFormat = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });
  return <div className="grid cols-2">
    {rows.map((rx) => {
      const date = new Date(rx.date);
      const published = rx.status === 'confirmed';
      return <Card key={rx.id} className="rx-card">
        <div className="rx-stack">
          <div>
            <h3><bdi>{rx.patientName || t('patient')}</bdi></h3>
            {Number.isFinite(date.getTime()) && <p className="muted">{dateFormat.format(date)}</p>}
          </div>
          <div className="rx-actions">
            <StatusBadge status={rx.status}/>
            {!!rx.orderStatus && <StatusBadge status={rx.orderStatus}/>}
            <span className="muted">{t('doctorRxMedicineCount', { count: rx.medicines.length })}</span>
          </div>
          {!!rx.medicines.length && <ul>
            {rx.medicines.map((item, index) => <li key={index}><bdi>{item.name}</bdi></li>)}
          </ul>}
          {rx.pharmacyName ? <p>{t('doctorRxSelected')}: <strong><bdi>{rx.pharmacyName}</bdi></strong></p>
            : published && !rx.pharmacyId ? <p className="muted">{t('doctorRxAwaiting')}</p>
            : published ? <p className="muted">{t('doctorRxPharmacyUnavailable')}</p>
            : <p className="muted">{t('doctorRxDraftStatus')}</p>}
        </div>
      </Card>;
    })}
  </div>;
}

export function DoctorPrescriptionPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('list');
  const [formState, setFormState] = useState(clearForm);
  const [rows, setRows] = useState<Prescription[]>([]);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [next, setNext] = useState<string | null>(null);
  const [options, setOptions] = useState<Recipient[]>([]);
  const [recipientPhase, setRecipientPhase] = useState<RecipientState['phase']>('loading');
  const [announced, setAnnounced] = useState(false);
  const latestPage = useRef(0);
  const latestRecipients = useRef(0);

  const loadPage = useCallback(async (startAfter?: string) => {
    const request = ++latestPage.current;
    setPhase('loading');
    try {
      const page = await api.listPrescriptions({ limit: 30, startAfter });
      if (request !== latestPage.current) return;
      setRows((prior) => startAfter ? mergeRows(prior, page.prescriptions) : page.prescriptions);
      setNext(page.nextCursor);
      setPhase('ready');
    } catch {
      if (request === latestPage.current) setPhase('error');
    }
  }, []);
  const loadRecipients = useCallback(async () => {
    const request = ++latestRecipients.current;
    setRecipientPhase('loading');
    try {
      const result = await api.listPrescribingRecipients();
      if (request !== latestRecipients.current) return;
      setOptions(result);
      setRecipientPhase('ready');
    } catch {
      if (request !== latestRecipients.current) return;
      setOptions([]);
      setRecipientPhase('error');
    }
  }, []);

  useEffect(() => {
    void loadPage();
    return () => { latestPage.current++; latestRecipients.current++; };
  }, [loadPage]);

  function chooseTab(value: string) {
    if (value !== 'list' && value !== 'review' && value !== 'manual') return;
    if (value === tab || formState.busy || (formState.dirty && !window.confirm(t('doctorRxDiscard')))) return;
    setAnnounced(false);
    setFormState(clearForm);
    setTab(value);
    if (value !== 'list') void loadRecipients();
  }

  function checkList() {
    setFormState(clearForm);
    setTab('list');
    void loadPage();
  }

  function published(rx: Prescription) {
    latestPage.current++;
    setRows((prior) => mergeRows([rx], prior));
    setPhase('ready');
    setFormState(clearForm);
    setTab('list');
    setAnnounced(true);
  }

  const context = {
    recipients: { options, phase: recipientPhase, retry: () => void loadRecipients() },
    onPublished: published, onFormState: setFormState, onCheckList: checkList,
  };
  return <div className="doctor-rx">
    <PageHead title={t('prescriptions')} subtitle={t('doctorRxWorkspaceHint')} actions={<div className="rx-actions">
      <button type="button" className="btn outline" disabled={formState.busy} onClick={() => chooseTab('review')}>
        <Upload size={16} aria-hidden="true"/> {t('newExtraction')}
      </button>
      <button type="button" className="btn primary" disabled={formState.busy} onClick={() => chooseTab('manual')}>
        <Plus size={16} aria-hidden="true"/> {t('doctorRxManualButton')}
      </button>
    </div>}/>
    {announced && <p className="alert green" role="status">{t('doctorRxPublished')}</p>}
    <Tabs tabs={[
      { id: 'list', label: t('prescriptions') }, { id: 'review', label: t('extractionReview') },
      { id: 'manual', label: t('doctorRxManualTab') },
    ]} active={tab} onChange={chooseTab}>
      {tab === 'list' && <div className="rx-stack" aria-busy={phase === 'loading'}>
        <div className="rx-actions">
          <button type="button" className="btn outline" disabled={phase === 'loading'}
            onClick={() => void loadPage()}>{t('refresh')}</button>
        </div>
        {phase === 'loading' && <p role="status">{t('loading')}</p>}
        {phase === 'error' && <div className="alert red" role="alert">
          <p>{t('doctorRxListFailed')}</p>
          <button type="button" className="btn outline" onClick={() => void loadPage()}>{t('retry')}</button>
        </div>}
        {phase === 'ready' && !rows.length && <Empty message={t('doctorRxListEmpty')}/>}
        {!!rows.length && <PrescriptionCards rows={rows}/>}
        {next && phase === 'ready' && <div className="rx-actions">
          <button type="button" className="btn outline" onClick={() => void loadPage(next)}>{t('doctorRxMore')}</button>
        </div>}
      </div>}
      {tab === 'manual' && <ManualPrescriptionForm {...context}/>}
      {tab === 'review' && <PrescriptionExtractionReview {...context}/>}
    </Tabs>
  </div>;
}
