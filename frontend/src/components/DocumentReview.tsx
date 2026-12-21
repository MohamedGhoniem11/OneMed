import React from 'react';
import { useTranslation } from 'react-i18next';
import type { ExtractionFieldStatus } from '../types';

export type DocumentFields = { patientName?: string | null; date?: string | null };

export function extractionFailure(error: unknown) {
  const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
  if (status === 413) return { key:'ocrLimit', retryable:false };
  if (status === 415) return { key:'ocrUnsupported', retryable:false };
  if (status === 422) return { key:'ocrUnreadable', retryable:true };
  return { key:'ocrUnavailable', retryable:typeof status !== 'number' || status === 408 || status === 429 || status >= 500 };
}

export function ExtractionProgress() {
  const {t} = useTranslation();
  const text = t('ocrReading');
  return <div role="status"><p>{text}</p><progress aria-label={text}/></div>;
}

export function DocumentReview({fields,fieldStatus,confidence,patient}: {
  fields?: DocumentFields; fieldStatus?: ExtractionFieldStatus;
  confidence?: number | null; patient?: string;
}) {
  const {t} = useTranslation();
  const clean = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase();
  const mismatch = fields?.patientName && patient && clean(fields.patientName) !== clean(patient);
  const field = (key: 'patientName' | 'date', label: string) => {
    const value = fields?.[key];
    const status = fieldStatus?.[key];
    return <div>
      {label}: <bdi>{value?.trim() ? value : t(status === 'uncertain' ? 'ocrFieldUncertain' : 'ocrFieldMissing')}</bdi>
      {value && status === 'uncertain' && <strong> · {t('ocrReviewNeeded')}</strong>}
    </div>;
  };
  return <div className="alert amber" role="status">
    <strong>{t('ocrCheckOriginal')}</strong>
    <p>{t('ocrDraftNotPublished')}</p>
    {field('patientName',t('ocrDocumentName'))}
    {field('date',t('date'))}
    {typeof confidence === 'number' && Number.isFinite(confidence) && <div>{t('confidenceLabel')}: {confidence}%</div>}
    {mismatch && <strong>{t('ocrNameMismatch')}</strong>}
  </div>;
}
