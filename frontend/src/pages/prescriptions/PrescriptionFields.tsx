import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Medicine, PrescribingRecipient } from '../../types';
import { Empty, Field } from '../../components/ui';

export type Recipient = PrescribingRecipient;
export type RecipientState = { options: Recipient[]; phase: 'loading' | 'ready' | 'error'; retry: () => void };
export type FormState = { dirty: boolean; busy: boolean };
export type MedicineRow = Medicine & { rowId: number };
export const medicineFields = ['name', 'dosage', 'frequency', 'duration'] as const;
export type MedicineField = typeof medicineFields[number] | 'instructions' | 'notes';

const fieldLength: Record<typeof medicineFields[number], number> = { name: 120, dosage: 80, frequency: 80, duration: 80 };
const requiredFor = (field: MedicineField, manual: boolean) => manual || field === 'name' || field === 'dosage';
export const emptyMedicine = (rowId: number): MedicineRow =>
  ({ rowId, name: '', dosage: '', frequency: '', duration: '' });

export function hasCompleteMedicines(rows: MedicineRow[], manual: boolean) {
  return rows.length > 0 && rows.length <= 50 && rows.every((row) => medicineFields.every((field) => (
    (!requiredFor(field, manual) || !!row[field].trim()) && row[field].trim().length <= fieldLength[field]
  )) && (row.instructions?.trim().length ?? 0) <= 300 && (row.notes?.trim().length ?? 0) <= 300);
}

export function reviewedMedicines(rows: MedicineRow[]): Medicine[] {
  return rows.map(({ name, dosage, frequency, duration, instructions, notes }) => ({
    name: name.trim(), dosage: dosage.trim(), frequency: frequency.trim(), duration: duration.trim(),
    ...(instructions?.trim() ? { instructions: instructions.trim() } : {}),
    ...(notes?.trim() ? { notes: notes.trim() } : {}),
  }));
}

export function publicationFailure(error: unknown) {
  const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
  if (status === 403) return { key: 'doctorRxPublicationDenied', uncertain: false } as const;
  if (status === 400 || status === 422) return { key: 'doctorRxPublicationInvalid', uncertain: false } as const;
  return { key: 'doctorRxPublicationUncertain', uncertain: true } as const;
}

export function RecipientPicker({ state, value, onChange, disabled, invalid }: {
  state: RecipientState; value: string; onChange: (id: string) => void; disabled: boolean; invalid?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [filter, setFilter] = useState('');
  const needle = filter.trim().normalize('NFKC').toLocaleLowerCase(i18n.language);
  const matching = state.options.filter((patient) => patient.id === value
    || patient.name.normalize('NFKC').toLocaleLowerCase(i18n.language).includes(needle));
  const labelFor = (patient: Recipient) => {
    const duplicate = state.options.some((other) => other.id !== patient.id && other.name === patient.name);
    if (!duplicate || !patient.dateOfBirth) return patient.name;
    const parsed = new Date(patient.dateOfBirth);
    if (!Number.isFinite(parsed.getTime())) return patient.name;
    const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' }).format(parsed);
    return patient.name + ' · ' + date;
  };
  return <div className="rx-stack">
    {state.phase === 'loading' && <p role="status">{t('doctorRxRecipientsLoading')}</p>}
    {state.phase === 'error' && <div className="alert red" role="alert">
      <p>{t('doctorRxRecipientsFailed')}</p>
      <button type="button" className="btn outline" onClick={state.retry}>{t('retry')}</button>
    </div>}
    {state.phase === 'ready' && !state.options.length && <Empty message={t('doctorRxRecipientsEmpty')}/>}
    {state.phase === 'ready' && state.options.length > 5 && <Field label={t('doctorRxFilterPatients')}>
      <input type="search" className="input" dir="auto" disabled={disabled} value={filter}
        onChange={(event) => setFilter(event.target.value)} />
    </Field>}
    <Field label={t('patient')} hint={t('doctorRxPatientHint')} error={invalid ? t('doctorRxChoosePatient') : undefined}>
      <select className="input" dir="auto" value={matching.some(({ id }) => id === value) ? value : ''}
        disabled={disabled || state.phase !== 'ready' || !state.options.length}
        onChange={(event) => onChange(event.target.value)}>
        <option value="">{t('noPatientSelected')}</option>
        {matching.map((patient) => <option key={patient.id} value={patient.id}>{labelFor(patient)}</option>)}
      </select>
    </Field>
    {state.phase === 'ready' && !!needle && !matching.length && <p role="status">{t('doctorRxNoMatchingPatients')}</p>}
  </div>;
}

export function MedicineEditor({ rows, manual, disabled, showErrors, ocrUncertain, savedNoteLabels, onAdd, onRemove, onChange }: {
  rows: MedicineRow[]; manual: boolean; disabled: boolean; showErrors?: boolean; ocrUncertain?: boolean; savedNoteLabels?: Record<'instructions' | 'notes', string>;
  onAdd: () => void; onRemove: (id: number) => void; onChange: (id: number, field: MedicineField, value: string) => void;
}) {
  const { t } = useTranslation();
  return <fieldset className="rx-rows rx-stack" disabled={disabled}>
    {rows.map((row, index) => <fieldset key={row.rowId} className="rx-row rx-stack">
      <legend>{t('medicine')} {index + 1}</legend>
      {!manual && row.needsReview && <p className="alert amber">{t('ocrReviewNeeded')}</p>}
      <div className="grid cols-2">
        {medicineFields.map((field) => <Field key={field} label={t(field)} hint={!manual && ocrUncertain
          && (row.needsReview || !row[field].trim()) ? t('reviewVerify') : undefined}
          error={showErrors && requiredFor(field, manual) && !row[field].trim() ? t('fieldRequired') : undefined}>
          <input className="input" dir="auto" value={row[field]} maxLength={fieldLength[field]}
            required={requiredFor(field, manual)} onChange={(event) => onChange(row.rowId, field, event.target.value)} />
        </Field>)}
      </div>
      {savedNoteLabels && (['instructions', 'notes'] as const).map(field => <Field key={field} label={savedNoteLabels[field]}>
        <textarea className="input" dir="auto" rows={2} maxLength={300} value={row[field] || ''}
          onChange={event => onChange(row.rowId, field, event.target.value)}/>
      </Field>)}
      <div className="rx-actions">
        <button type="button" className="btn danger" aria-label={t('doctorRxRemoveMedicine', { number: index + 1 })}
          onClick={() => onRemove(row.rowId)}><Trash2 size={16} aria-hidden="true"/> {t('delete')}</button>
      </div>
    </fieldset>)}
    <div className="rx-actions">
      <button type="button" className="btn outline" disabled={rows.length >= 50} onClick={onAdd}>
        <Plus size={16} aria-hidden="true"/> {t('addMedication')}
      </button>
    </div>
  </fieldset>;
}
