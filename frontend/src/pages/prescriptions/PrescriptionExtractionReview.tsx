import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../../api/client';
import type { Prescription } from '../../types';
import { Card, Empty, Field } from '../../components/ui';
import { DocumentReview, ExtractionProgress, extractionFailure } from '../../components/DocumentReview';
import {
  emptyMedicine, hasCompleteMedicines, MedicineEditor, publicationFailure,
  RecipientPicker, reviewedMedicines,
} from './PrescriptionFields';
import type { FormState, MedicineRow, RecipientState } from './PrescriptionFields';

type Extraction = Awaited<ReturnType<typeof api.extractPrescription>>;

export function PrescriptionExtractionReview({ recipients, onPublished, onFormState, onCheckList }: {
  recipients: RecipientState; onPublished: (rx: Prescription) => void;
  onFormState: (state: FormState) => void; onCheckList: () => void;
}) {
  const { t } = useTranslation();
  const ids = useRef(1);
  const inFlight = useRef(false);
  const [patientId, setPatientId] = useState('');
  const [source, setSource] = useState<Extraction>();
  const [selectedFile, setSelectedFile] = useState<File>();
  const [preview, setPreview] = useState('');
  const [retryFile, setRetryFile] = useState<File>();
  const [rows, setRows] = useState<MedicineRow[]>([]);
  const [draftId, setDraftId] = useState('');
  const [zoom, setZoom] = useState(100);
  const [rotate, setRotate] = useState(0);
  const [reading, setReading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [error, setError] = useState<{ key: string; uncertain: boolean }>();
  const [checked, setChecked] = useState(false);
  const [verified, setVerified] = useState(false);
  const busy = reading || publishing;
  const recipient = recipients.phase === 'ready' ? recipients.options.find((option) => option.id === patientId) : undefined;
  const dirty = !!(patientId || selectedFile || rows.length || draftId);
  const pdf = !!selectedFile && /\.pdf$/i.test(selectedFile.name);
  const confidence = source?.ocrConfidence;
  useEffect(() => onFormState({ dirty, busy }), [dirty, busy, onFormState]);

  useEffect(() => {
    if (!selectedFile || typeof URL.createObjectURL !== 'function') {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  function clear() {
    setRows([]); setSource(undefined); setSelectedFile(undefined); setRetryFile(undefined);
    setExtractError(''); setError(undefined); setDraftId(''); setPatientId('');
    setZoom(100); setRotate(0); setChecked(false); setVerified(false);
  }

  async function read(file?: File, retry = false) {
    if (!file || inFlight.current || draftId) return;
    if (!retry && rows.length && !window.confirm(t('clearData'))) return;
    if (!/\.(jpg|jpeg|png|webp|pdf)$/i.test(file.name)) {
      setExtractError('ocrUnsupported');
      setRetryFile(undefined); setVerified(false);
      return;
    }
    if (!file.size || file.size > 50 * 1024 * 1024) {
      setExtractError(file.size ? 'ocrLimit' : 'ocrEmpty');
      setRetryFile(undefined); setVerified(false);
      return;
    }
    inFlight.current = true;
    setReading(true); setSelectedFile(file); setSource(undefined); setRows([]);
    setRetryFile(undefined); setExtractError(''); setError(undefined);
    setVerified(false); setChecked(false); setZoom(100); setRotate(0);
    try {
      const extracted = await api.extractPrescription(file);
      setSource(extracted);
      if (extracted.items.length > 50) { setExtractError('doctorRxTooMany'); return; }
      setRows(extracted.items.map(({ name, dosage, frequency, duration, needsReview }) => ({
        rowId: ids.current++, name: name || '', dosage: dosage || '', frequency: frequency || '',
        duration: duration || '', needsReview,
      })));
    } catch (failure) {
      const info = extractionFailure(failure);
      setExtractError(info.key);
      if (info.retryable) setRetryFile(file);
    } finally {
      setReading(false); inFlight.current = false;
    }
  }

  async function publish(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (!source || !verified || !recipient || !hasCompleteMedicines(rows, false)
        || inFlight.current || extractError || error?.uncertain) return;
    inFlight.current = true;
    setPublishing(true); setError(undefined);
    const items = reviewedMedicines(rows);
    try {
      let id = draftId;
      if (!id) {
        const draft = await api.createPrescription({ patientId: recipient.id, items, extractionConfidence: confidence ?? undefined });
        id = draft.id;
        setDraftId(id);
      }
      onPublished(await api.confirmPrescription(id, items));
    } catch (failure) {
      const info = publicationFailure(failure);
      setError(info);
      if (info.key === 'doctorRxPublicationDenied') recipients.retry();
    } finally {
      setPublishing(false); inFlight.current = false;
    }
  }

  return <form noValidate className="grid cols-2" aria-busy={busy} onSubmit={(event) => void publish(event)}>
    <Card title={t('sourceDocument')}>
      <div className="rx-stack">
        <Field label={t('uploadPrompt')} hint="PDF · JPG · PNG · WebP · 50 MB">
          <input className="input" type="file" disabled={busy || !!draftId} accept=".jpg,.jpeg,.png,.webp,.pdf"
            onChange={(event) => { void read(event.target.files?.[0]); event.target.value = ''; }}/>
        </Field>
        {reading && <ExtractionProgress/>}
        {extractError && <div className="alert red" role="alert">
          <p>{t(extractError)}</p>
          {retryFile && <button type="button" className="btn outline" disabled={busy}
            onClick={() => void read(retryFile, true)}>{t('retry')}</button>}
        </div>}
        {preview && pdf && <a className="btn outline" href={preview} target="_blank" rel="noopener noreferrer">{t('doctorRxOpenPdf')}</a>}
        {preview && !pdf && <>
          <div className="rx-actions">
            <button type="button" className="btn outline" onClick={() => setZoom((value) => Math.min(250, value + 50))}
              aria-label={t('zoomIn')}>+</button>
            <button type="button" className="btn outline" onClick={() => setZoom((value) => Math.max(50, value - 50))}
              aria-label={t('zoomOut')}>−</button>
            <button type="button" className="btn outline" onClick={() => setRotate((value) => (value + 90) % 360)}
              aria-label={t('rotate')}>↻</button>
          </div>
          <div className="rx-source"><img src={preview} alt={t('uploadedPrescriptionAlt')} data-zoom={zoom} data-rotation={rotate}/></div>
        </>}
        {source && <>
          {!!source.warnings?.length && <p className="alert amber">{t('ocrReviewNeeded')}</p>}
          <DocumentReview fields={source.fields} fieldStatus={source.fieldStatus} confidence={confidence} patient={recipient?.name}/>
          <details open={!preview}><summary>{t('sourceDocument')}</summary>
            <pre className="rx-extracted-text" dir="auto">{source.rawText}</pre>
          </details>
        </>}
        <RecipientPicker state={recipients} value={patientId} disabled={busy || !!draftId}
          onChange={(id) => { setPatientId(id); setVerified(false); }} invalid={checked && !recipient}/>
      </div>
    </Card>
    <Card title={t('extractedMedicines')}>
      <div className="rx-stack">
        {source && !rows.length && <Empty message={t('ocrNoPrescriptionRows')}/>}
        <MedicineEditor rows={rows} manual={false} disabled={busy || !source || !!extractError} showErrors={checked}
          ocrUncertain={!!source && (confidence == null || confidence < 80 || rows.some((row) => row.needsReview))}
          onChange={(id, field, value) => {
            setVerified(false);
            setRows((prior) => prior.map((row) => row.rowId === id ? { ...row, [field]: value } : row));
          }}
          onAdd={() => { const id = ids.current++; setVerified(false); setRows((prior) => [...prior, emptyMedicine(id)]); }}
          onRemove={(id) => { setVerified(false); setRows((prior) => prior.filter((row) => row.rowId !== id)); }}/>
        <p className="disclaimer">{t('extractionDisclaimer')}</p>
        {!!source && <label>
          <input type="checkbox" checked={verified} disabled={busy} onChange={(event) => setVerified(event.target.checked)}/>
          {' '}{t('doctorRxConfirmIdentity')}
        </label>}
        {error && <div role="alert" className="alert red">
          <p>{t(error.key)}</p>
          {error.uncertain && <button type="button" className="btn outline" onClick={onCheckList}>{t('doctorRxCheckList')}</button>}
        </div>}
        <div className="form-actions">
          <button type="button" className="btn outline" disabled={busy} onClick={() => {
            if (!dirty || window.confirm(t('clearData'))) clear();
          }}>{t('clear')}</button>
          <button type="submit" className="btn primary" disabled={busy || !source || !verified || !recipient
            || !!extractError || !!error?.uncertain}>
            {t('doctorRxConfirmReviewed')}
          </button>
        </div>
      </div>
    </Card>
  </form>;
}
