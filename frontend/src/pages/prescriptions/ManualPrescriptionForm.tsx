import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../../api/client';
import type { Prescription } from '../../types';
import { Card, Field, Modal } from '../../components/ui';
import {
  emptyMedicine, hasCompleteMedicines, MedicineEditor, publicationFailure,
  RecipientPicker, reviewedMedicines,
} from './PrescriptionFields';
import type { FormState, MedicineRow, RecipientState } from './PrescriptionFields';

export function ManualPrescriptionForm({ recipients, onPublished, onFormState, onCheckList }: {
  recipients: RecipientState; onPublished: (rx: Prescription) => void;
  onFormState: (state: FormState) => void; onCheckList: () => void;
}) {
  const { t } = useTranslation();
  const rowIds = useRef(2);
  const inFlight = useRef(false);
  const [patientId, setPatientId] = useState('');
  const [reason, setReason] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<MedicineRow[]>([emptyMedicine(1)]);
  const [checked, setChecked] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{key: string; uncertain: boolean}>();

  const recipient = recipients.phase === 'ready' ? recipients.options.find((patient) => patient.id === patientId) : undefined;
  const complete = hasCompleteMedicines(rows, true);
  const dirty = !!(patientId || reason.trim() || diagnosis.trim() || notes.trim() || rows.some((row) =>
    row.name.trim() || row.dosage.trim() || row.frequency.trim() || row.duration.trim()));
  useEffect(() => onFormState({ dirty, busy }), [dirty, busy, onFormState]);

  function reviewManual(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (recipient && complete && !error?.uncertain && !busy) {
      setError(undefined);
      setReview(true);
    }
  }

  async function publish() {
    if (!recipient || !complete || inFlight.current || error?.uncertain) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.createManualPrescription({
        patientId: recipient.id,
        items: reviewedMedicines(rows),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
        ...(diagnosis.trim() ? { diagnosis: diagnosis.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      onPublished(result);
    } catch (failure) {
      const status = publicationFailure(failure);
      setError(status);
      if (status.key === 'doctorRxPublicationDenied') recipients.retry();
      setReview(false);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <Card title={t('doctorRxManualTab')}>
    <form noValidate className="rx-stack" onSubmit={reviewManual} aria-busy={busy}>
      <p className="muted">{t('doctorRxManualHint')}</p>
      <RecipientPicker state={recipients} value={patientId} onChange={setPatientId} disabled={busy}
        invalid={checked && !recipient}/>
      <div className="grid cols-2">
        <Field label={t('doctorRxReason')}>
          <input className="input" dir="auto" value={reason} maxLength={500} disabled={busy}
            onChange={(event) => setReason(event.target.value)}/>
        </Field>
        <Field label={t('doctorRxDiagnosis')}>
          <input className="input" dir="auto" value={diagnosis} maxLength={500} disabled={busy}
            onChange={(event) => setDiagnosis(event.target.value)}/>
        </Field>
      </div>
      {checked && !rows.length && <p role="alert" className="alert amber">{t('doctorRxNoMedicine')}</p>}
      <MedicineEditor rows={rows} manual disabled={busy} showErrors={checked}
        onAdd={() => { const id = rowIds.current++; setRows((prior) => [...prior, emptyMedicine(id)]); }}
        onRemove={(id) => setRows((prior) => prior.filter((row) => row.rowId !== id))}
        onChange={(id, field, value) => setRows((prior) => prior.map((row) => row.rowId === id ? { ...row, [field]: value } : row))}/>
      <Field label={t('notes')}>
        <textarea className="input" dir="auto" rows={3} value={notes} maxLength={1000} disabled={busy}
          onChange={(event) => setNotes(event.target.value)}/>
      </Field>
      {error && <div role="alert" className="alert red">
        <p>{t(error.key)}</p>
        {error.uncertain && <button type="button" className="btn outline" onClick={onCheckList}>{t('doctorRxCheckList')}</button>}
      </div>}
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={busy || recipients.phase !== 'ready' || !!error?.uncertain}>
          {t('doctorRxReview')}
        </button>
      </div>
    </form>
    {review && <Modal title={t('doctorRxReviewTitle')} onClose={() => { if (!busy) setReview(false); }}
      footer={<>
        <button className="btn outline" type="button" disabled={busy} onClick={() => setReview(false)}>{t('cancel')}</button>
        <button className="btn primary" type="button" disabled={busy || !recipient} aria-busy={busy}
          onClick={() => void publish()}>{t('doctorRxPublish')}</button>
      </>}>
      <p>{t('doctorRxPublishFor', { name: recipient?.name || '' })}</p>
      <ul>
        {rows.map(({ rowId, name, dosage, frequency, duration }) =>
          <li key={rowId}><bdi>{[name.trim(), dosage.trim(), frequency.trim(), duration.trim()].join(' · ')}</bdi></li>)}
      </ul>
    </Modal>}
  </Card>;
}
