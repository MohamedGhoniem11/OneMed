import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeFullName } from '../../../shared/person-names.js';
import { updateMyProfile } from '../api/client';
import { BilingualNameFields, nameErrors } from '../components/BilingualNameFields';
import { Card, Field } from '../components/ui';
import { useAuth } from './AuthContext';

const copy = {
  en: {
    heading: 'Account contact details',
    explanation: 'Edit your display names and account contact number. This does not change your sign-in email, verified credentials, organization, or permissions.',
    remove: 'Clear contact number',
    failed: 'Could not save your account contact details. Check the number and try again.',
  },
  ar: {
    heading: '\u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u062a\u0648\u0627\u0635\u0644 \u0644\u0644\u062d\u0633\u0627\u0628',
    explanation: '\u064a\u0645\u0643\u0646\u0643 \u062a\u0639\u062f\u064a\u0644 \u0627\u0644\u0627\u0633\u0645\u064a\u0646 \u0627\u0644\u0645\u0639\u0631\u0648\u0636\u064a\u0646 \u0648\u0631\u0642\u0645 \u0627\u0644\u062a\u0648\u0627\u0635\u0644. \u0644\u0646 \u064a\u062a\u063a\u064a\u0631 \u0628\u0631\u064a\u062f \u0627\u0644\u062f\u062e\u0648\u0644 \u0623\u0648 \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0645\u0648\u062b\u0642\u0629 \u0623\u0648 \u0627\u0644\u0645\u0624\u0633\u0633\u0629 \u0623\u0648 \u0627\u0644\u0635\u0644\u0627\u062d\u064a\u0627\u062a.',
    remove: '\u0645\u0633\u062d \u0631\u0642\u0645 \u0627\u0644\u062a\u0648\u0627\u0635\u0644',
    failed: '\u062a\u0639\u0630\u0651\u0631 \u062d\u0641\u0638 \u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u062a\u0648\u0627\u0635\u0644. \u062a\u062d\u0642\u0651\u0642 \u0645\u0646 \u0627\u0644\u0631\u0642\u0645 \u0648\u062d\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062e\u0631\u0649.',
  },
};

export function StaffContactSettings() {
  const { session, setUser } = useAuth();
  const { i18n, t } = useTranslation();
  const words = i18n.dir() === 'rtl' ? copy.ar : copy.en;
  const owner = session?.user;
  const read = () => ({ nameEn: owner?.nameEn || '', nameAr: owner?.nameAr || '', phone: owner?.phone || '' });
  const [draft, setDraft] = useState(read);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  if (!owner || owner.role === 'patient') return null;
  const starting = read();
  const namesChanged = draft.nameEn !== starting.nameEn || draft.nameAr !== starting.nameAr;
  const phoneChanged = draft.phone !== starting.phone;
  const changed = namesChanged || phoneChanged;
  const set = (key: keyof typeof draft, value: string) => { setDraft(prior => ({ ...prior, [key]: value })); setNotice(''); };
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!owner || !changed || pending.current) return;
    const invalid = namesChanged ? nameErrors(draft, t) : {};
    setErrors(invalid);
    setNotice('');
    if (Object.keys(invalid).length) return;
    const contact = namesChanged ? { nameEn: normalizeFullName(draft.nameEn), nameAr: normalizeFullName(draft.nameAr) } : {};
    pending.current = true;
    setBusy(true);
    try {
      const reply = await updateMyProfile({ ...contact, ...(phoneChanged && { phone: draft.phone.trim() }) });
      if (!reply || (reply.uid !== owner.uid && reply.id !== owner.uid)
          || typeof reply.name !== 'string' || typeof reply.phone !== 'string') throw Error('Profile not confirmed');
      const saved = { name: reply.name, nameEn: reply.nameEn, nameAr: reply.nameAr, phone: reply.phone };
      setUser({ ...owner, ...saved });
      setDraft({ nameEn: saved.nameEn || '', nameAr: saved.nameAr || '', phone: saved.phone });
      setNotice(t('saved'));
    } catch {
      setErrors({ form: words.failed });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return <Card title={words.heading}>
    <p>{words.explanation}</p>
    <form noValidate onSubmit={save}>
      <fieldset disabled={busy}>
        {!owner.nameEn && <p><strong>{t('currentNameOnFile')}</strong> <bdi dir="auto">{owner.name}</bdi></p>}
        <BilingualNameFields values={draft} onChange={set} errors={errors}
          required={Boolean(owner.nameEn && owner.nameAr) || namesChanged}/>
        <Field label={t('phoneNumber')}>
          <input className="input" type="tel" name="phone" autoComplete="tel" inputMode="tel" dir="ltr"
            value={draft.phone} maxLength={30} onChange={e => set('phone', e.target.value)}/>
        </Field>
        <p><strong>{t('email')}</strong> <bdi dir="ltr">{owner.email}</bdi></p>
        {errors.form && <p className="alert red" role="alert">{errors.form}</p>}
        <p role="status">{notice}</p>
        <div className="form-actions">
          <button type="submit" className="btn primary" disabled={!changed || busy} aria-busy={busy}>{t('save')}</button>
          {draft.phone && <button type="button" className="btn outline" onClick={() => set('phone', '')}>{words.remove}</button>}
          {changed && <button type="button" className="btn outline" onClick={() => {
            setDraft(starting); setErrors({}); setNotice('');
          }}>{t('cancel')}</button>}
        </div>
      </fieldset>
    </form>
  </Card>;
}
