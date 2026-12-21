import React from 'react';
import { useTranslation } from 'react-i18next';
import type { AssistantReply } from '../types';
import { Badge } from './ui';

export function AssistantMetadata({reply, clinical=false}: {reply: AssistantReply; clinical?: boolean}) {
  const {t} = useTranslation();
  const range = reply.dateRange;
  const from = range?.from;
  const to = range?.to;
  const evidence = reply.evidence ?? [];
  return <>
    {clinical && reply.confidence && <div className="chat-sources">
      <Badge tone={reply.confidence === 'Knowledge Gap' ? 'gray' : 'amber'}>
        {t(reply.confidence === 'Knowledge Gap' ? 'knowledgeGapShort' : reply.confidence.toLowerCase())}
      </Badge>
    </div>}
    {clinical && <div className="chat-sources">{t('assistantDateRange')}: {' '}
      {from || to ? <bdi>{[from,to].filter((day,i,days)=>day && days.indexOf(day)===i).join(' – ')}</bdi> : t('assistantDateUnavailable')}
    </div>}
    {evidence.length > 0 ? <div className="chat-sources">
      <strong>{t('assistantSources')}</strong>
      <ul>{evidence.map((item,i)=><li key={i}><bdi>{item.source || item.type}{item.date ? ' · '+item.date : ''}</bdi></li>)}</ul>
    </div> : reply.sources?.length ? <div className="chat-sources">
      {t('assistantSources')}: <bdi>{reply.sources.join(' · ')}</bdi>
    </div> : null}
    {!clinical && reply.reviewStatus === 'needs_physician_review' && <p className="disclaimer">{t('assistantReviewRequired')}</p>}
    {reply.disclaimer && <p className="disclaimer" dir="auto">{reply.disclaimer}</p>}
  </>;
}

export function AssistantFailure({message,retry,busy=false}: {message: string; retry?: () => void; busy?: boolean}) {
  const {t} = useTranslation();
  return <div className="alert red" role="alert">
    <span dir="auto">{message}</span>
    {retry && <button type="button" className="btn sm outline" disabled={busy} onClick={retry}>{t('retry')}</button>}
  </div>;
}
