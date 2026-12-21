import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../../api/client';
import { Card, ConfirmDialog } from '../../components/ui';
import type { Prescription } from '../../types';
import { emptyMedicine, hasCompleteMedicines, MedicineEditor, reviewedMedicines, type FormState, type MedicineRow } from './PrescriptionFields';

export const rxDraftWords = {
  en: {
    load: 'Loading the saved draft…', resume: 'Review saved draft', unavailable: 'This draft is no longer available to review.',
    retry: 'Try loading the draft again', list: 'Back to prescriptions',
    source: 'The original scan is not stored with this draft. Compare these saved entries with the original prescription before publishing.',
    verified: 'I matched the patient and every entry to the original prescription.',
    discard: 'Discard draft', discarded: 'Unpublished draft discarded.',
    savedNoteLabels: { instructions: 'Medicine instructions', notes: 'Medicine notes' },
    ask: 'Discard this unpublished draft?', askBody: 'This removes it from the work list without replacing the draft or changing a published prescription.',
    unconfirmed: 'The change could not be verified. Check the prescription list before trying again.',
  },
  ar: {
    load: 'جارٍ تحميل المسودة المحفوظة…', resume: 'راجع المسودة المحفوظة', unavailable: 'هذه المسودة لم تعد متاحة للمراجعة.',
    retry: 'جرّب تحميل المسودة مرة تانية', list: 'ارجع للوصفات الطبية',
    source: 'النسخة المصوّرة الأصلية مش محفوظة مع المسودة. راجع البنود دي مع الوصفة الأصلية قبل الإصدار.',
    verified: 'راجعت هوية المريض وكل بند في الوصفة الأصلية.',
    discard: 'استبعد المسودة', discarded: 'تم استبعاد المسودة غير الصادرة.',
    savedNoteLabels: { instructions: 'تعليمات الدواء', notes: 'ملاحظات الدواء' },
    ask: 'تستبعد المسودة غير الصادرة؟', askBody: 'ده هيشيلها من قائمة العمل من غير ما يستبدل المسودة أو يغيّر وصفة صادرة.',
    unconfirmed: 'ما قدرناش نأكد التغيير. راجع قائمة الوصفات قبل المحاولة مرة تانية.',
  },
};

const idOK = /^[A-Za-z0-9_-]{1,160}$/u;
const codeOf = (e: unknown) => e && typeof e === 'object' && 'status' in e ? e.status : null;
const changed = (error: unknown) => [401, 403, 404, 409, 410].some(status => status === codeOf(error));

export function SavedPrescriptionReview({ draftId, onPublished, onDiscarded, onFormState, onCheckList }: {
  draftId: string; onPublished: (rx: Prescription) => void; onDiscarded: () => void;
  onFormState: (state: FormState) => void; onCheckList: () => void;
}) {
  const { i18n, t } = useTranslation();
  const words = i18n.language.startsWith('ar') ? rxDraftWords.ar : rxDraftWords.en;
  const [draft, setDraft] = useState<Prescription>();
  const [rows, setRows] = useState<MedicineRow[]>([]);
  const [retry, setRetry] = useState(0);
  const [loadIssue, setLoadIssue] = useState<'gone' | 'retry'>();
  const [issue, setIssue] = useState<'gone' | 'uncertain' | 'invalid'>();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [verified, setVerified] = useState(false);
  const [checked, setChecked] = useState(false);
  const [asking, setAsking] = useState(false);
  const rowID = useRef(1);
  const working = useRef(false);
  const mounted = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const terminal = issue === 'gone' || issue === 'uncertain';

  useEffect(() => {
    mounted.current = true;
    heading.current?.focus();
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => onFormState({ dirty, busy }), [dirty, busy, onFormState]);
  useEffect(() => {
    setLoadIssue(undefined);
    if (!idOK.test(draftId)) { setLoadIssue('gone'); return; }
    const request = new AbortController();
    void api.getSavedPrescriptionDraft(draftId, request.signal).then((result) => {
      if (request.signal.aborted) return;
      if (result.id !== draftId || result.status !== 'pending' || result.orderStatus || result.pharmacyId ||
          result.conversationId || !Array.isArray(result.medicines) || result.medicines.length > 50) {
        setLoadIssue('gone'); return;
      }
      setRows(result.medicines.map((item) => ({
        rowId: rowID.current++, name: item.name || '', dosage: item.dosage || '', frequency: item.frequency || '',
        duration: item.duration || '', ...(item.instructions && { instructions: item.instructions }),
        ...(item.notes && { notes: item.notes }),
      })));
      setDraft(result);
    }).catch(error => { if (!request.signal.aborted) setLoadIssue(changed(error) ? 'gone' : 'retry'); });
    return () => request.abort();
  }, [draftId, retry]);

  function edited() {
    setDirty(true);
    setVerified(false);
    setIssue(undefined);
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (!draft || working.current || terminal || !verified || !hasCompleteMedicines(rows, false)) return;
    working.current = true;
    setBusy(true); setIssue(undefined);
    try {
      const confirmed = await api.confirmPrescription(draftId, reviewedMedicines(rows));
      if (confirmed.id !== draftId || confirmed.status !== 'confirmed') throw new Error('Draft publication unverified');
      if (mounted.current) onPublished(confirmed);
    } catch (error) {
      if (mounted.current) setIssue(changed(error) ? 'gone' : [400, 422].some(status => status === codeOf(error)) ? 'invalid' : 'uncertain');
    } finally {
      if (mounted.current) setBusy(false);
      working.current = false;
    }
  }

  async function discard() {
    if (!draft || working.current || terminal) return;
    working.current = true;
    setBusy(true); setIssue(undefined);
    try {
      const removed = await api.discardSavedPrescriptionDraft(draftId);
      if (removed.id !== draftId || removed.status !== 'discarded') throw new Error('Draft discard unverified');
      if (mounted.current) onDiscarded();
    } catch (error) {
      if (mounted.current) { setAsking(false); setIssue(changed(error) ? 'gone' : 'uncertain'); }
    } finally {
      if (mounted.current) setBusy(false);
      working.current = false;
    }
  }

  return <Card>
    <div className="rx-stack">
      <h2 ref={heading} tabIndex={-1}>{words.resume}</h2>
      {!draft && !loadIssue && <p role="status">{words.load}</p>}
      {loadIssue && <div role="alert" className="alert red">
        <p>{loadIssue === 'gone' ? words.unavailable : words.unconfirmed}</p>
        {loadIssue === 'retry' && <button type="button" className="btn outline" onClick={() => setRetry(n => n + 1)}>{words.retry}</button>}
      </div>}
      {draft && <>
        <p>{t('patient')}: <strong><bdi>{draft.patientName || t('notRecorded')}</bdi></strong></p>
        <p className="hint">{words.source}</p>
        <form noValidate className="rx-stack" onSubmit={event => void publish(event)} aria-busy={busy}>
          <MedicineEditor rows={rows} manual={false} showErrors={checked} savedNoteLabels={words.savedNoteLabels} disabled={busy || terminal}
            onChange={(id, field, value) => {
              edited();
              setRows(items => items.map(row => row.rowId === id ? { ...row, [field]: value } : row));
            }}
            onAdd={() => {
              const id = rowID.current++; edited();
              setRows(items => [...items, emptyMedicine(id)]);
            }}
            onRemove={id => { edited(); setRows(items => items.filter(row => row.rowId !== id)); }}/>
          <label><input type="checkbox" checked={verified} disabled={busy || terminal}
            onChange={event => setVerified(event.target.checked)}/>{' '}{words.verified}</label>
          {issue && <p className="alert red" role="alert">{issue === 'gone' ? words.unavailable
            : issue === 'invalid' ? t('doctorRxPublicationInvalid') : words.unconfirmed}</p>}
          <div className="form-actions">
            <button className="btn outline" type="button" disabled={busy || terminal} onClick={() => setAsking(true)}>{words.discard}</button>
            <button className="btn primary" type="submit" disabled={busy || terminal || !verified}>
              {t('doctorRxConfirmReviewed')}
            </button>
          </div>
        </form>
      </>}
      <div className="form-actions">
        <button className="btn outline" type="button" disabled={busy}
          onClick={() => { if (!dirty || terminal || window.confirm(t('doctorRxDiscard'))) onCheckList(); }}>{words.list}</button>
      </div>
      {asking && <ConfirmDialog title={words.ask} message={words.askBody} busy={busy} confirmLabel={words.discard}
        onConfirm={() => void discard()} onClose={() => { if (!working.current) setAsking(false); }}/>}
    </div>
  </Card>;
}
