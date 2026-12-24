import { SecretInput } from '../components/SecretInput';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { API_MODE, authenticatorSettings, type AuthenticatorStatus } from '../api/client';
import { Card, Field, useToast } from '../components/ui';
import { useAuth } from './AuthContext';
import { pinDigits } from './pin-copy';

const en = {
  title: 'Authenticator MFA', adminTitle: 'Organization-wide sign-in policy',
  disabled: 'MFA is disabled by your administrator.', enrolled: 'Your authenticator is enabled.',
  optional: 'Authenticator MFA is optional. Use a code from a separate authenticator app after your password.',
  legacy: 'The existing staff sign-in policy is active. Staff with an enrolled passkey use it instead.',
  passkey: 'You sign in with a passkey instead of an authenticator code.',
  on: 'Allow optional MFA', off: 'Disable MFA for everyone',
  offWarning: 'This turns off authenticator codes and staff passkeys for everyone. It does not turn off sign-in PINs. Old enrollments will not reactivate if you allow MFA again.',
  onWarning: 'Users can opt in to MFA. Current authenticator and passkey enrollments will not carry over. Staff and administrators should set up an independent factor again.',
  proceed: 'Save policy', enable: 'Set up authenticator', confirm: 'Verify and enable MFA',
  password: 'Current password', code: 'Six-digit code', secret: 'Setup key',
  instructions: 'Open your authenticator app, add a time-based account named OneMed, and enter the setup key. Do not share it. Type the current six-digit code below.',
  cancel: 'Cancel', retry: 'Try again', loading: 'Loading security settings…',
  failed: 'Could not complete the change. Check the password or code, or reload the page to see the current policy.',
  saved: 'Authenticator enabled. Sign in again to use it.',
  policySaved: 'Policy saved. Sign in again if prompted.',
  newPin: 'Set up a sign-in PIN', skip: 'Continue without a PIN',
  recommend: 'We recommend adding a PIN after your password. A PIN adds a check but is not an independent authentication factor.',
};
const ar: typeof en = {
  title: 'المصادقة بتطبيق الرموز', adminTitle: 'سياسة تسجيل الدخول على مستوى النظام',
  disabled: 'عطّل مسؤول النظام المصادقة متعددة العوامل.', enrolled: 'تطبيق المصادقة مفعّل لحسابك.',
  optional: 'المصادقة بتطبيق الرموز اختيارية. استخدم رمزًا من تطبيق مصادقة منفصل بعد إدخال كلمة المرور.',
  legacy: 'سياسة تسجيل الدخول الحالية للموظفين مفعّلة. الموظفون الذين لديهم مفتاح مرور يستخدمونه بدلًا من الرمز.',
  passkey: 'تسجّل الدخول باستخدام مفتاح مرور بدلًا من رمز تطبيق المصادقة.',
  on: 'السماح بالمصادقة الاختيارية', off: 'إيقاف المصادقة متعددة العوامل للجميع',
  offWarning: 'سيتم إيقاف رموز المصادقة ومفاتيح مرور الموظفين للجميع. لن تتأثر رموز PIN. لن تعود طرق المصادقة السابقة تلقائيًا عند السماح بها من جديد.',
  onWarning: 'يمكن للمستخدمين تفعيل المصادقة اختياريًا. لن تُنقل إعدادات تطبيق المصادقة أو مفاتيح المرور الحالية. ننصح الموظفين ومسؤولي النظام بإعداد عامل مصادقة مستقل مرة أخرى.',
  proceed: 'حفظ السياسة', enable: 'إعداد تطبيق المصادقة', confirm: 'التحقق وتفعيل المصادقة',
  password: 'كلمة المرور الحالية', code: 'رمز من ستة أرقام', secret: 'مفتاح الإعداد',
  instructions: 'افتح تطبيق المصادقة، وأضف حسابًا باسم OneMed يستخدم رموزًا مؤقتة، ثم أدخل مفتاح الإعداد. لا تشارك المفتاح. اكتب الرمز الحالي المكوّن من ستة أرقام أدناه.',
  cancel: 'إلغاء', retry: 'إعادة المحاولة', loading: 'جارٍ تحميل إعدادات الأمان…',
  failed: 'تعذّر إكمال التغيير. تحقّق من كلمة المرور أو الرمز، أو أعد تحميل الصفحة للاطلاع على السياسة الحالية.',
  saved: 'تم تفعيل تطبيق المصادقة. سجّل الدخول مرة أخرى لاستخدامه.',
  policySaved: 'تم حفظ السياسة. سجّل الدخول مرة أخرى إذا طُلب منك ذلك.',
  newPin: 'إعداد رمز PIN لتسجيل الدخول', skip: 'المتابعة بدون رمز PIN',
  recommend: 'ننصح بإضافة رمز PIN بعد كلمة المرور. يضيف هذا الرمز خطوة تحقق إضافية، لكنه ليس عامل مصادقة مستقلًا.',
};
function useCopy() {
  const { i18n } = useTranslation();
  return i18n.language.startsWith('ar') ? ar : en;
}
export function AuthenticatorSettings() {
  const c = useCopy();
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const uid = session?.user.uid;
  const isAdmin = session?.user.role === 'admin';
  const [status, setStatus] = useState<AuthenticatorStatus | null>(null);
  const [reload, setReload] = useState(0);
  const [action, setAction] = useState<'enable' | 'disable' | 'enroll' | null>(null);
  const [secret, setSecret] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!uid || API_MODE !== 'api') return;
    const abort = new AbortController();
    void authenticatorSettings<AuthenticatorStatus>('', undefined, abort.signal).then(value => {
      if (!abort.signal.aborted) setStatus(value);
    }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, [uid, reload]);
  if (!uid || API_MODE !== 'api') return null;
  function edit(next: typeof action) {
    setAction(next); setPassword(''); setCode(''); setSecret(''); setError(false); setSuccess(false);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!status || !action || busy) return;
    setBusy(true); setError(false);
    try {
      if (action !== 'enroll') {
        await authenticatorSettings('', { enabled: action === 'enable', revision: status.revision, currentPassword: password });
        edit(null); setSuccess(true); setReload(value => value + 1);
        window.dispatchEvent(new Event('onemed:authenticator-policy-changed'));
      } else if (!secret) {
        const value = await authenticatorSettings<{secret: string}>('/setup', { currentPassword: password });
        setSecret(value.secret);
      } else {
        await authenticatorSettings('/enable', { code });
        edit(null);
        toast(c.saved);
        navigate('/login', { replace: true });
        await logout();
      }
    } catch { setError(true); }
    finally { setBusy(false); setPassword(''); }
  }
  const passwordField = <Field label={c.password}><SecretInput name="currentPassword" className="input"
    maxLength={128} autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)}/></Field>;
  return <>
    {isAdmin && status && <Card title={c.adminTitle}>
      <p>{status.mode === 'disabled' ? c.disabled : status.mode === 'optional' ? c.optional : c.legacy}</p>
      <div className="form-actions">
        {status.mode !== 'optional' && <button type="button" className="btn outline" onClick={() => edit('enable')}>{c.on}</button>}
        {status.mode !== 'disabled' && <button type="button" className="btn outline" onClick={() => edit('disable')}>{c.off}</button>}
      </div>
      {(action === 'enable' || action === 'disable') && <form onSubmit={submit}>
        <p>{action === 'enable' ? c.onWarning : c.offWarning}</p>
        {passwordField}
        <div className="form-actions">
          <button type="submit" className="btn primary" disabled={busy}>{c.proceed}</button>
          <button type="button" className="btn outline" disabled={busy} onClick={() => edit(null)}>{c.cancel}</button>
        </div>
      </form>}
      {success && <p role="status">{c.policySaved}</p>}
    </Card>}
    <Card title={c.title}>
      {!status && !error && <p role="status">{c.loading}</p>}
      {status && <p>{status.mode === 'disabled' ? c.disabled : status.passkeyEnabled ? c.passkey
        : status.enrolled ? c.enrolled : status.canEnroll ? c.optional : c.legacy}</p>}
      {status?.recommendPin && <p>{c.recommend}</p>}
      {status?.canEnroll && !status.passkeyEnabled && !status.enrolled && action !== 'enroll' &&
        <button type="button" className="btn outline" onClick={() => edit('enroll')}>{c.enable}</button>}
      {action === 'enroll' && <form onSubmit={submit}>
        {secret ? <>
          <p>{c.instructions}</p>
          <p>{c.secret}: <code dir="ltr">{secret}</code></p>
          <Field label={c.code}><input dir="ltr" name="code" className="input" inputMode="numeric" autoComplete="one-time-code"
            required minLength={6} maxLength={6} value={code} onChange={e => setCode(pinDigits(e.target.value))}/></Field>
        </> : passwordField}
        <div className="form-actions">
          <button className="btn primary" type="submit" disabled={busy}>{secret ? c.confirm : c.enable}</button>
          <button className="btn outline" type="button" disabled={busy} onClick={() => edit(null)}>{c.cancel}</button>
        </div>
      </form>}
      {error && <><p className="alert red" role="alert">{c.failed}</p>
        {!status && <button type="button" className="btn outline"
          onClick={() => { setError(false); setReload(value => value + 1); }}>{c.retry}</button>}</>}
    </Card>
  </>;
}

export function SignInPinRecommendation({ settingsTo }: { settingsTo: string }) {
  const c = useCopy();
  const { session } = useAuth();
  const uid = session?.user.uid;
  const [key, setKey] = useState('');
  useEffect(() => {
    if (!uid || API_MODE !== 'api') return;
    const abort = new AbortController();
    const sync = () => void authenticatorSettings<AuthenticatorStatus>('', undefined, abort.signal).then(value => {
      if (abort.signal.aborted) return;
      const next = 'onemed:pin-choice:' + uid + ':' + (value.revision ?? 'initial');
      let dismissed = false;
      try { dismissed = window.localStorage.getItem(next) === 'yes'; } catch { /* browser storage is optional */ }
      setKey(value.recommendPin && !dismissed ? next : '');
    }).catch(() => {});
    sync();
    window.addEventListener('onemed:authenticator-policy-changed', sync);
    return () => {
      abort.abort();
      window.removeEventListener('onemed:authenticator-policy-changed', sync);
    };
  }, [uid, session?.token]);
  if (!key) return null;
  function dismiss() {
    try { window.localStorage.setItem(key, 'yes'); } catch { /* still dismiss in this browser session */ }
    setKey('');
  }
  return <section className="alert" aria-label={c.newPin}>
    <p>{c.recommend}</p>
    <div className="form-actions">
      <Link className="btn primary" to={settingsTo} onClick={dismiss}>{c.newPin}</Link>
      <button type="button" className="btn outline" onClick={dismiss}>{c.skip}</button>
    </div>
  </section>;
}
