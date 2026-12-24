import { SecretInput } from '../components/SecretInput';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Fingerprint } from 'lucide-react';
import { useAuth } from './AuthContext';
import { rememberPasskeyEnrollment } from './passkey-notice';
import { Field } from '../components/ui';
import { getStaffPasskeyStatus, staffPasskeyEnrollmentOptions, verifyStaffPasskeyEnrollment } from '../api/client';

const copy = {
  en: {
    title: 'Staff passkeys', note: 'Use a device passkey instead of an authenticator code after your password. Keep a second passkey on another device to avoid getting locked out.',
    password: 'Current password', add: 'Add a passkey', wait: 'Waiting for your device…',
    failed: 'Could not add the passkey. Check the address you opened and try again.',
    unavailable: 'This browser or address does not support passkeys. Use OneMed’s configured address in a supported browser.',
    count: 'Passkeys enrolled',
  },
  ar: {
    title: 'مفاتيح مرور الموظفين', note: 'بعد إدخال كلمة المرور، استخدم مفتاح مرور على جهازك بدلًا من رمز تطبيق المصادقة. احتفظ بمفتاح ثانٍ على جهاز آخر حتى لا تفقد الوصول.',
    password: 'كلمة المرور الحالية', add: 'إضافة مفتاح مرور', wait: 'في انتظار جهازك…',
    failed: 'تعذّرت إضافة مفتاح المرور. تحقّق من عنوان الموقع وحاول مرة أخرى.',
    unavailable: 'هذا المتصفح أو العنوان لا يدعم مفاتيح المرور. افتح عنوان ون ميد المُعدّ في متصفح يدعمها.',
    count: 'مفاتيح المرور المسجّلة',
  },
};

export function PasskeySettings() {
  const { i18n } = useTranslation();
  const t = i18n.language.startsWith('ar') ? copy.ar : copy.en;
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState<{ eligible: boolean; count: number } | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const eligibleRole = ['doctor', 'lab_staff', 'hospital_admin', 'admin'].includes(session?.user.role ?? '');
  const supported = window.isSecureContext && typeof window.PublicKeyCredential === 'function';
  useEffect(() => {
    if (!eligibleRole) return;
    let active = true;
    const sync = () => void getStaffPasskeyStatus().then(result => {
      if (active) setStatus(result);
    }).catch(() => {});
    sync();
    window.addEventListener('onemed:authenticator-policy-changed', sync);
    return () => { active = false; window.removeEventListener('onemed:authenticator-policy-changed', sync); };
  }, [eligibleRole, session?.user.uid]);
  if (!status?.eligible) return null;

  async function enroll(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || busy || !supported) return;
    setBusy(true);
    setError(false);
    try {
      const { startRegistration } = await import('@simplewebauthn/browser');
      const { ticket, options } = await staffPasskeyEnrollmentOptions(password);
      const response = await startRegistration({ optionsJSON: options });
      await verifyStaffPasskeyEnrollment(ticket, response);
      // Keep the short-lived notice even if the route guard signs out first.
      rememberPasskeyEnrollment();
      navigate('/login', { replace: true, state: { passkeyEnrolled: true } });
      await logout();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
      setPassword('');
    }
  }

  return <section aria-labelledby="staff-passkey-heading" className="card">
    <h2 id="staff-passkey-heading"><Fingerprint size={18} aria-hidden="true"/> {t.title}</h2>
    <p>{t.note}</p>
    <p>{t.count}: {status.count}</p>
    {supported ? <form className="auth-body" onSubmit={enroll}>
      <Field label={t.password}><SecretInput className="input" autoComplete="current-password" required
        value={password} onChange={event => setPassword(event.target.value)} disabled={busy} /></Field>
      <button className="btn primary" disabled={busy} aria-busy={busy}>{busy ? t.wait : t.add}</button>
    </form> : <p role="status">{t.unavailable}</p>}
    {error && <p className="alert red" role="alert">{t.failed}</p>}
  </section>;
}
