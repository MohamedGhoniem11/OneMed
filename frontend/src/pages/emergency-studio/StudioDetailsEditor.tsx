import { useEffect, useRef, useState, type FormEvent } from 'react';
import { readOwnEmergencyDetails, saveOwnEmergencyDetails, type OwnEmergencyDetails } from '../../api/client';
import { Card, Field } from '../../components/ui';
import { clinicalCopy } from '../clinical/clinical-source-copy';
import './studio.css';

const copy = {
  en: {
    title: 'Edit emergency information', open: 'Edit details', close: 'Close editor', save: 'Save details', retry: 'Try again',
    hint: 'Only you can edit these details here. People with your link can see only the fields you enable under sharing settings. Changes apply to active QR and NFC links.',
    loading: 'Loading your emergency information…', saved: 'Emergency information saved.',
    failed: 'Could not load your emergency information.', saveError: 'Could not save your details. Check the entries and try again.',
    lines: 'Put one item on each line. Leave blank to clear the list.', bloodGroup: 'Blood type', unknown: 'Not recorded',
    allergies: 'Allergies', chronicDiseases: 'Chronic conditions', activeMedications: 'Current medications',
    emergencyContacts: 'Emergency contacts', addContact: 'Add contact', removeContact: 'Remove contact',
    name: 'Contact name', phone: 'Phone number', relationship: 'Relationship (optional)',
    primaryPhysician: 'Primary physician', primaryPhysicianPhone: 'Physician phone number',
    tooMany: 'Check the number and length of entries: at most 30 allergies and conditions (60 characters each), and 50 medications (120 characters each).',
  },
  ar: {
    title: 'تعديل معلومات الطوارئ', open: 'تعديل البيانات', close: 'إغلاق التعديل', save: 'حفظ البيانات', retry: 'حاول مرة أخرى',
    hint: 'أنت فقط من يمكنه تعديل هذه البيانات هنا. من لديه الرابط يمكنه رؤية الحقول التي تختار مشاركتها فقط. تظهر التغييرات على روابط QR وNFC النشطة.',
    loading: 'جارٍ تحميل معلومات الطوارئ…', saved: 'تم حفظ معلومات الطوارئ.',
    failed: 'تعذّر تحميل معلومات الطوارئ.', saveError: 'تعذّر الحفظ. راجع البيانات وحاول مرة أخرى.',
    lines: 'اكتب كل عنصر في سطر منفصل. اترك الحقل فارغًا لمسح القائمة.', bloodGroup: 'فصيلة الدم', unknown: 'غير مسجّلة',
    allergies: 'الحساسية', chronicDiseases: 'الأمراض المزمنة', activeMedications: 'الأدوية الحالية',
    emergencyContacts: 'جهات الاتصال في الطوارئ', addContact: 'إضافة جهة اتصال', removeContact: 'حذف جهة الاتصال',
    name: 'اسم جهة الاتصال', phone: 'رقم الهاتف', relationship: 'صلة القرابة (اختياري)',
    primaryPhysician: 'الطبيب المعالج', primaryPhysicianPhone: 'رقم هاتف الطبيب',
    tooMany: 'راجع عدد العناصر وطولها: بحد أقصى ٣٠ عنصرًا لكل من الحساسية والأمراض (٦٠ حرفًا للعنصر)، و٥٠ دواءً (١٢٠ حرفًا لكل دواء).',
  },
};
const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const listFields = [['allergies', 30, 60], ['chronicDiseases', 30, 60], ['activeMedications', 50, 120]] as const;
const listText = (details: OwnEmergencyDetails) => ({
  allergies: details.allergies.join('\n'),
  chronicDiseases: details.chronicDiseases.join('\n'),
  activeMedications: details.activeMedications.join('\n'),
});
const errorMessages = ['failed', 'saveError', 'tooMany'] as const;
type ErrorMessage = (typeof errorMessages)[number];

export function StudioDetailsEditor({ locale, online, busy, onSaved, clinicalProfile = false }: {
  locale: string; online: boolean; busy: boolean; onSaved: () => void; clinicalProfile?: boolean;
}) {
  const base = copy[locale.startsWith('ar') ? 'ar' : 'en'];
  const c = clinicalCopy(locale);
  const labels = clinicalProfile ? { ...base, title: c.clinicalEditorTitle, open: c.clinicalEditor } : base;
  const [open, setOpen] = useState(false);
  return <Card title={labels.title} action={!open && (
    <button type="button" className="btn outline" onClick={() => setOpen(true)} disabled={!online}>{labels.open}</button>
  )}>
    <p className="muted">{labels.hint}</p>
    <p className="muted">{c.allergyUnknown} {c.allergyCorrection}</p>
    {open && <DetailsForm labels={labels} online={online} busy={busy} close={() => setOpen(false)} onSaved={onSaved}/>}
  </Card>;
}

function DetailsForm({ labels, online, busy, close, onSaved }: {
  labels: typeof copy.en; online: boolean; busy: boolean; close: () => void; onSaved: () => void;
}) {
  const [baseline, setBaseline] = useState<OwnEmergencyDetails | null>(null);
  const [draft, setDraft] = useState<OwnEmergencyDetails | null>(null);
  const [lists, setLists] = useState<ReturnType<typeof listText> | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<ErrorMessage | null>(null);
  const [attempt, retry] = useState(0);
  const operation = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    operation.current = controller;
    void readOwnEmergencyDetails(controller.signal).then(details => {
      if (controller.signal.aborted) return;
      setBaseline(details); setDraft(details); setLists(listText(details));
    }).catch(() => {
      if (!controller.signal.aborted) setError('failed');
    });
    return () => {
      controller.abort();
      operation.current?.abort();
    };
  }, [attempt]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || !lists || !baseline || saving || !online || busy) return;
    setError(null);
    setSaved(false);
    const updated = { ...draft };
    for (const [key, count, length] of listFields) {
      const values = [...new Set(lists[key].split(/\r?\n/u).map(value => value.trim()).filter(Boolean))];
      if (values.length > count || values.some(value => value.length > length)) {
        setError('tooMany'); return;
      }
      updated[key] = values;
    }
    const changed = Object.fromEntries(Object.entries(updated).filter(([key, value]) =>
      JSON.stringify(value) !== JSON.stringify(baseline[key as keyof OwnEmergencyDetails])));
    if (!Object.keys(changed).length) return;
    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    try {
      const { details } = await saveOwnEmergencyDetails(changed, controller.signal);
      if (controller.signal.aborted) return;
      setBaseline(details); setDraft(details); setLists(listText(details)); setSaved(true); onSaved();
    } catch {
      if (!controller.signal.aborted) setError('saveError');
    } finally {
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  const set = <K extends keyof OwnEmergencyDetails>(key: K, value: OwnEmergencyDetails[K]) => {
    setSaved(false);
    setDraft(previous => previous ? { ...previous, [key]: value } : previous);
  };
  const footer = <button type="button" className="btn outline" onClick={close} disabled={saving}>{labels.close}</button>;
  if (!draft || !lists) return <div className="studio-actions">
    {error ? <><p role="alert">{labels[error]}</p><button type="button" className="btn outline" disabled={!online}
      onClick={() => { setError(null); retry(value => value + 1); }}>{labels.retry}</button></> : <p role="status">{labels.loading}</p>}
    {footer}
  </div>;

  const changed = JSON.stringify(draft) !== JSON.stringify(baseline) ||
    (baseline && JSON.stringify(lists) !== JSON.stringify(listText(baseline)));

  return <form onSubmit={save} autoComplete="off" className="studio-details-form">
    <fieldset disabled={saving || !online}>
      <label>{labels.bloodGroup}
        <select className="input" value={draft.bloodGroup} onChange={event => set('bloodGroup', event.target.value)}>
          <option value="">{labels.unknown}</option>
          {bloodGroups.map(value => <option dir="ltr" key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <p className="muted">{labels.lines}</p>
      {listFields.map(([key, count, length]) => <Field key={key} label={labels[key]}>
        <textarea className="input" rows={3} maxLength={count * (length + 1)} value={lists[key]}
          onChange={event => { setSaved(false); setLists({ ...lists, [key]: event.target.value }); }}/>
      </Field>)}
      <fieldset>
        <legend>{labels.emergencyContacts}</legend>
        {draft.emergencyContacts.map((contact, index) => <fieldset key={index} className="studio-contact">
          <legend>{labels.emergencyContacts} {index + 1}</legend>
          {(['name', 'phone', 'relationship'] as const).map(key => <label key={key}>{labels[key]}
            <input className="input" value={contact[key]} type={key === 'phone' ? 'tel' : 'text'}
              dir={key === 'phone' ? 'ltr' : 'auto'} inputMode={key === 'phone' ? 'tel' : undefined}
              required={key !== 'relationship'} maxLength={key === 'phone' ? 35 : key === 'name' ? 80 : 40}
              onChange={event => set('emergencyContacts', draft.emergencyContacts.map((item, i) =>
                index === i ? { ...item, [key]: event.target.value } : item))}/>
          </label>)}
          <button type="button" className="btn outline" onClick={() =>
            set('emergencyContacts', draft.emergencyContacts.filter((_, i) => i !== index))}>{labels.removeContact}</button>
        </fieldset>)}
        {draft.emergencyContacts.length < 5 && <button type="button" className="btn outline"
          onClick={() => set('emergencyContacts', [...draft.emergencyContacts, { name: '', phone: '', relationship: '' }])}>
          {labels.addContact}
        </button>}
      </fieldset>
      {(['primaryPhysician', 'primaryPhysicianPhone'] as const).map(key => <label key={key}>{labels[key]}
        <input className="input" value={draft[key]} type={key === 'primaryPhysicianPhone' ? 'tel' : 'text'}
          dir={key === 'primaryPhysicianPhone' ? 'ltr' : 'auto'} inputMode={key === 'primaryPhysicianPhone' ? 'tel' : undefined}
          maxLength={key === 'primaryPhysicianPhone' ? 35 : 80} onChange={event => set(key, event.target.value)}/>
      </label>)}
    </fieldset>
    {error && <p role="alert" className="alert red">{labels[error]}</p>}
    {saved && <p role="status">{labels.saved}</p>}
    <div className="studio-actions">
      <button type="submit" className="btn primary" disabled={saving || !online || busy || !changed}>{labels.save}</button>
      {footer}
    </div>
  </form>;
}
