import { useRecoveryCopy } from '../auth/recovery-copy';
import { SecretInput } from '../components/SecretInput';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { BilingualNameFields, nameErrors } from '../components/BilingualNameFields';
import { normalizeFullName } from '../../../shared/person-names.js';
import { useAuth } from '../auth/AuthContext';
import { clearPasskeyEnrollmentNotice, hasPasskeyEnrollmentNotice } from '../auth/passkey-notice';
import * as api from '../api/client';
import type { Role } from '../types';
import { Badge, Field, useToast } from '../components/ui';
import { AuthFrame } from './public-ui/PublicFrame';
import { pinDigits, usePinCopy } from '../auth/pin-copy';
import { usePublicCopy } from './public-ui/copy';
import { StaffRequestForm, StaffStatus } from './public-ui/StaffRequest';
import { isStaffRole } from './public-ui/staff-registration-api';
import { useFacilityCopy } from './public-ui/facility-copy';
import { useStaffCopy } from './public-ui/staff-registration-copy';
export { Landing } from './public-ui/Landing';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^01[0125]\d{8}$/;
const STEPS = ['profile', 'emergencyContact', 'roleDetails', 'confirm'];
const ROLE_OPTIONS: { id: Role; key: string; invite?: boolean }[] = [
  { id:'patient', key:'patient' },
  { id:'doctor', key:'doctor' },
  { id:'lab_staff', key:'labStaff', invite:true },
  { id:'pharmacy', key:'pharmacy', invite:true },
  { id:'hospital_admin', key:'hospitalAdmin', invite:true },
  { id:'admin', key:'admin', invite:true },
];
const roleLabel = (key: string, t: (k: string) => string, invite?: boolean) =>
  `${t(key)}${invite ? ` · ${t('byInvitation')}` : ''}`;

export function Register() {
  const { t } = useTranslation(); const { language, copy } = usePublicCopy();
  const facilityCopy=useFacilityCopy();
  const { copy: staffCopy } = useStaffCopy();
  const { register, verifyOtp } = useAuth(); const nav = useNavigate(); const {toast} = useToast();
  const [step,setStep] = useState(0);
  const [form,setForm] = useState<any>({role:'patient',nameEn:'',nameAr:'',email:'',password:'',phone:'',emergencyContact:{name:'',relationship:'',phone:''},nationalId:'',dateOfBirth:'',gender:'',bloodGroup:'',city:'',address:'',allergies:'',chronicDiseases:''});
  const [otp,setOtp] = useState('');
  const [challengeId,setChallengeId] = useState<string | null>(null);
  const [busy,setBusy] = useState(false);
  const [errors,setErrors] = useState<Record<string,string>>({});
  const set = (k:string,v:any)=>setForm((f:any)=>({...f,[k]:v}));
  const setE = (k:string,v:string)=>setForm((f:any)=>({...f,emergencyContact:{...f.emergencyContact,[k]:v}}));
  const cls = (key:string)=>`input ${errors[key]?'invalid':''}`;
  // Only patients and doctors can self-register; staff accounts are provisioned
  // by an administrator. Eligible staff send an application instead.
  const requestRole = isStaffRole(form.role) ? form.role : null;
  const inviteOnly = !!requestRole || form.role === 'admin';
  const clinician=form.role==='doctor';
  const stepList=clinician ? STEPS.filter(key=>key!=='emergencyContact') : STEPS;
  const displayStep=clinician && step>1 ? step-1 : step;
  const goBack = () => { setErrors({}); if (step>0 && step<4) setStep(clinician && step===2 ? 0 : step-1); else nav('/'); };

  const validate = (stepNo:number) => {
    const e:Record<string,string> = {};
    if (stepNo===0) {
      Object.assign(e, nameErrors(form, t));
      if (!form.email.trim()) e.email = t('fieldRequiredNamed',{field:t('email')});
      else if (!EMAIL_RE.test(form.email.trim())) e.email = t('invalidEmail');
      if (!form.password) e.password = t('fieldRequiredNamed',{field:t('password')});
      else if (form.password.length<8) e.password = t('passwordShort');
      if (!form.phone.trim()) e.phone = t('fieldRequiredNamed',{field:t('phoneNumber')});
      else if (!PHONE_RE.test(form.phone.trim())) e.phone = t('invalidPhone');
    }
    if (stepNo===1) {
      if (!form.emergencyContact.name.trim()) e.ecName = t('fieldRequiredNamed',{field:t('name')});
      if (!form.emergencyContact.relationship) e.ecRelationship = t('fieldRequiredNamed',{field:t('relationship')});
      if (!form.emergencyContact.phone.trim()) e.ecPhone = t('fieldRequiredNamed',{field:t('phoneNumber')});
      else if (!PHONE_RE.test(form.emergencyContact.phone.trim())) e.ecPhone = t('invalidPhone');
    }
    if (stepNo===2 && form.role==='patient') {
      if (!/^\d{14}$/.test(form.nationalId)) e.nationalId = t('invalidNationalId');
      if (!form.dateOfBirth) e.dateOfBirth = t('fieldRequiredNamed',{field:t('dateOfBirth')});
      if (!['male','female'].includes(form.gender)) e.gender = t('fieldRequiredNamed',{field:t('gender')});
    }
    if (stepNo===2 && clinician) {
      if (!form.specialty?.trim()) e.specialty=t('fieldRequiredNamed',{field:t('specialty')});
      if (!form.licenseNumber || form.licenseNumber.trim().length<3) e.licenseNumber=t('fieldRequiredNamed',{field:t('licenseNumber')});
    }
    if (stepNo===2 && ['patient','doctor'].includes(form.role) && !form.city.trim()) {
      e.city = t('fieldRequiredNamed',{field:t('city')});
    }
    return e;
  };

  const next = async () => {
    const found = validate(step);
    if (Object.keys(found).length) { setErrors(found); toast(t('checkFields'),true); return; }
    setErrors({});
    if (step<3) { setStep(clinician && step===0 ? 2 : step+1); return; }
    setBusy(true);
    try {
      const allergies:string[] = String(form.allergies||'').split(/[,،]/).map(s=>s.trim()).filter(Boolean);
      const chronicDiseases:string[] = String(form.chronicDiseases||'').split(/[,،]/).map(s=>s.trim()).filter(Boolean);
      let profile: Record<string, any> = {};
      if (form.role==='patient') {
        profile = { patient:{ nationalId:form.nationalId, dateOfBirth:form.dateOfBirth, gender:form.gender,
          ...(form.bloodGroup && { bloodGroup:form.bloodGroup }), city:form.city.trim(), address:form.address, allergies, chronicDiseases } };
      } else if (form.role==='doctor') {
        profile = { doctor:{ specialty:form.specialty.trim(), licenseNumber:form.licenseNumber.trim(), city:form.city.trim(), ...(form.clinicName?.trim() && {clinicName:form.clinicName.trim()}) } };
      }
      const r = await register({ nameEn:normalizeFullName(form.nameEn), nameAr:normalizeFullName(form.nameAr),
        email:form.email, password:form.password, role:form.role,
        phone:form.phone, ...(!clinician && {emergencyContact:form.emergencyContact}), ...profile });
      if (r.requiresOtp) {
        setChallengeId(r.challengeId);
        setStep(4);
      } else {
        toast(t('registrationComplete'));
        nav('/login', { replace: true });
      }
    }
    catch(e:any){ setErrors({form:e.message||t('error')}); toast(e.message||t('error'),true); }
    finally { setBusy(false); }
  };

  const verify = async () => {
    if (!challengeId || busy) return;
    if (!/^\d{6}$/.test(otp)) { setErrors({otp:t('invalidOtp')}); return; }
    setErrors({});
    setBusy(true);
    try {
      await verifyOtp(challengeId, otp);
      toast(t('registrationComplete'));
      nav('/login', { replace: true });
    } catch(e:any) {
      setErrors({form:e.message||t('error')});
      toast(e.message||t('error'),true);
    } finally {
      setBusy(false);
    }
  };

  const fields = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (Object.keys(errors).length) fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);
  const digits = new Intl.NumberFormat(language);
  return <AuthFrame title={t('register')} description={copy.authRegisterNote} onBack={goBack}
    lead={step < 4 && !inviteOnly ? <div className="public-steps">
      <p role="status">{t('step')} {digits.format(displayStep + 1)} {t('of')} {digits.format(stepList.length)}</p>
      <ol className="stepper" aria-label={t('registrationSteps')}>
        {stepList.map((key, i) => <li key={key} className={i < displayStep ? 'done' : i === displayStep ? 'current' : ''}
          aria-current={i === displayStep ? 'step' : undefined}>
          <span className="stepper-num" aria-hidden="true">{i < displayStep ? <CheckCircle2 size={14}/> : digits.format(i + 1)}</span>
          <span className="stepper-label">{t(key)}</span>
        </li>)}
      </ol>
    </div> : step === 4 ? <p role="status">{t('otp')}</p> : undefined}>
    <form className="auth-body" ref={fields} noValidate onSubmit={event => {
      event.preventDefault();
      if (!busy && !inviteOnly) void (step < 4 ? next() : verify());
    }}>
      {errors.form && <div className="alert red" role="alert">{errors.form}</div>}
      {step===0 && <>
        <h2 className="sr-only">{t('profile')}</h2>
        <Field label={t('role')} hint={form.role === 'admin' ? staffCopy.systemAdmin : undefined}>
          <select name="role" className={cls('role')} value={form.role} onChange={e=>set('role',e.target.value)}>
            {ROLE_OPTIONS.map(r=><option key={r.id} value={r.id}>{isStaffRole(r.id) ? t(r.key) + ' · ' + staffCopy.requestOnly : roleLabel(r.key,t,r.invite)}</option>)}
          </select>
        </Field>
        {!inviteOnly && <><BilingualNameFields values={form} errors={errors} onChange={set}/>
        <Field label={t('email')} error={errors.email}><input name="email" dir="ltr" inputMode="email" spellCheck={false} className={cls('email')} type="email" value={form.email} onChange={e=>set('email',e.target.value)} autoComplete="email"/></Field>
        <Field label={t('phoneNumber')} error={errors.phone}><input name="phone" type="tel" inputMode="tel" dir="ltr" className={cls('phone')} value={form.phone} onChange={e=>set('phone',e.target.value)} autoComplete="tel"/></Field>
        <Field label={t('password')} error={errors.password} hint={t('passwordHint')}><SecretInput name="password" className={cls('password')} value={form.password} onChange={e=>set('password',e.target.value)} autoComplete="new-password"/></Field></>}
      </>}
      {step===1 && <>
        <h2 className="form-section-title">{t('emergencyContact')} <Badge tone="red">{t('required')}</Badge></h2>
        <p className="muted">{t('emergencyContactHint')}</p>
        <Field label={t('fullNameArabic')} error={errors.ecName}><input className={cls('ecName')} dir="rtl" value={form.emergencyContact.name} onChange={e=>setE('name',e.target.value)}/></Field>
        <Field label={t('phoneNumber')} error={errors.ecPhone}><input name="emergencyPhone" type="tel" inputMode="tel" dir="ltr" className={cls('ecPhone')} value={form.emergencyContact.phone} onChange={e=>setE('phone',e.target.value)} autoComplete="section-emergency tel"/></Field>
        <Field label={t('relationship')} error={errors.ecRelationship}>
          <select className={cls('ecRelationship')} value={form.emergencyContact.relationship} onChange={e=>setE('relationship',e.target.value)}>
            <option value="">-</option>
            {[['Spouse','relSpouse'],['Parent','relParent'],['Sibling','relSibling'],['Child','relChild'],['Friend','relFriend'],['Other','relOther']].map(([value,key])=><option key={value} value={value}>{t(key)}</option>)}
          </select>
        </Field>
      </>}
      {step===2 && <>
        <h2 className="form-section-title">{form.role==='patient'?t('patient'):roleLabelKeyFor(form.role,t)} {t('roleDetails')}</h2>
        {form.role==='patient'?<>
          <Field label={t('nationalId')} error={errors.nationalId}><input name="nationalId" dir="ltr" inputMode="numeric" className={cls('nationalId')} maxLength={14} value={form.nationalId} onChange={e=>set('nationalId',e.target.value)}/></Field>
          <div className="grid cols-2">
            <Field label={t('dateOfBirth')} error={errors.dateOfBirth}><input name="dateOfBirth" className={cls('dateOfBirth')} type="date" value={form.dateOfBirth} onChange={e=>set('dateOfBirth',e.target.value)}/></Field>
            <Field label={t('gender')} error={errors.gender}><select name="gender" className={cls('gender')} value={form.gender} onChange={e=>set('gender',e.target.value)}>
              <option value="" disabled>{copy.chooseOption}</option><option value="male">{t('male')}</option><option value="female">{t('female')}</option>
            </select></Field>
          </div>
          <Field label={t('bloodGroup')}><select name="bloodGroup" className="input" value={form.bloodGroup} onChange={e=>set('bloodGroup',e.target.value)}>
            <option value="">{t('notRecorded')}</option>{['A+','A-','B+','B-','AB+','AB-','O+','O-'].map(g=><option key={g}>{g}</option>)}
          </select></Field>
          <Field label={t('city')} error={errors.city}><input name="city" className={cls('city')} value={form.city} onChange={e=>set('city',e.target.value)}/></Field>
          <Field label={t('allergies')} hint={t('commaSeparated')}><input className="input" value={form.allergies} onChange={e=>set('allergies',e.target.value)}/></Field>
          <Field label={t('chronicConditions')} hint={t('commaSeparated')}><input className="input" value={form.chronicDiseases} onChange={e=>set('chronicDiseases',e.target.value)}/></Field>
        </>:<>
          {(form.role==='hospital_admin'||form.role==='admin') && <div className="alert amber">{t('inviteNote')}</div>}
          {form.role==='doctor' && <>
            <p className="hint">{facilityCopy.clinician}</p>
            <Field label={t('specialty')} error={errors.specialty}><input name="specialty" maxLength={80} className={cls('specialty')} value={form.specialty||''} onChange={e=>set('specialty',e.target.value)}/></Field>
            <Field label={t('licenseNumber')} error={errors.licenseNumber}><input name="licenseNumber" maxLength={40} className={cls('licenseNumber')} value={form.licenseNumber||''} onChange={e=>set('licenseNumber',e.target.value)}/></Field>
            <Field label={facilityCopy.clinic}><input className="input" name="clinicName" dir="auto" maxLength={100} value={form.clinicName || ''} onChange={e=>set('clinicName',e.target.value)}/></Field>
          </>}
          <Field label={t('city')} error={errors.city}><input name="city" className={cls('city')} value={form.city} onChange={e=>set('city',e.target.value)}/></Field>
        </>}
      </>}
      {step===3 && <>
        <h2 className="form-section-title">{t('confirm')}</h2>
        {inviteOnly && <div className="alert amber" role="status">{t('inviteNote')}</div>}
        <dl className="confirm-list">
          <dt>{t('fullNameEnglish')}</dt><dd><bdi dir="ltr" lang="en">{normalizeFullName(form.nameEn)}</bdi></dd>
          <dt>{t('fullNameArabic')}</dt><dd><bdi dir="rtl" lang="ar">{normalizeFullName(form.nameAr)}</bdi></dd>
          <dt>{t('email')}</dt><dd>{form.email}</dd>
          <dt>{t('phoneNumber')}</dt><dd><bdi dir="ltr">{form.phone}</bdi></dd>
          {!clinician && <><dt>{t('emergencyContact')}</dt><dd>{form.emergencyContact.name} - <bdi dir="ltr">{form.emergencyContact.phone}</bdi></dd></>}
          {clinician && <><dt>{t('specialty')}</dt><dd>{form.specialty}</dd><dt>{t('licenseNumber')}</dt><dd>{form.licenseNumber}</dd>{form.clinicName?.trim() && <><dt>{facilityCopy.clinic}</dt><dd>{form.clinicName}</dd></>}</>}
          <dt>{t('role')}</dt><dd>{roleLabelKeyFor(form.role,t)}</dd>
          {form.role==='patient' && <>
            <dt>{t('gender')}</dt><dd>{t(form.gender)}</dd>
            <dt>{t('bloodGroup')}</dt><dd><bdi>{form.bloodGroup || t('notRecorded')}</bdi></dd>
          </>}
          {form.city.trim() && <><dt>{t('city')}</dt><dd dir="auto">{form.city.trim()}</dd></>}
        </dl>
        <p className="disclaimer">{t('aiDisclaimerRegister')}</p>
      </>}
      {step===4 && challengeId && <>
        <h2 className="form-section-title">{t('otp')}</h2>
        <p className="muted">{t('otpHint')}</p>
        <Field label={t('verifyOtp')} error={errors.otp}><input name="verificationCode" dir="ltr" className={cls('otp')} maxLength={6} inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></Field>
      </>}
      <div className="form-actions">
        {!inviteOnly && (step < 4
          ? <button type="submit" className="btn primary" disabled={busy} aria-busy={busy}>{busy ? t('loading') : t(step === 3 ? 'confirm' : 'continue')}</button>
          : <button type="submit" className="btn primary" disabled={busy || !challengeId} aria-busy={busy}>{busy ? t('loading') : t('verifyOtp')}</button>)}
        {!inviteOnly && <Link className="public-auth-link" to="/login">{t('login')}</Link>}
      </div>
    </form>
    {step === 0 && requestRole && <StaffRequestForm key={requestRole} role={requestRole} />}
    {step === 0 && <StaffStatus />}
    {inviteOnly && <div className="auth-body"><Link className="public-auth-link" to="/login">{t('login')}</Link></div>}
  </AuthFrame>;
}

/** Localized role name without the invitation suffix. */
function roleLabelKeyFor(role: Role, t: (k: string) => string) {
  const key = role === 'lab_staff' ? 'labStaff' : role === 'hospital_admin' ? 'hospitalAdmin' : role;
  return t(key);
}

const passkeyLoginCopy = {
  en: { use:'Use your passkey', hint:'Confirm on your device to finish signing in.', failed:'Passkey sign-in did not finish. Start sign-in again if the request expired.', enrolled:'Passkey saved. Sign in again with your new passkey.' },
  ar: { use:'استخدم مفتاح المرور', hint:'أكّد على جهازك لإكمال تسجيل الدخول.', failed:'لم يكتمل تسجيل الدخول بمفتاح المرور. ابدأ من جديد إذا انتهت صلاحية الطلب.', enrolled:'تم حفظ مفتاح المرور. سجّل الدخول مرة أخرى باستخدام المفتاح الجديد.' },
};

export function Login() {
  const recovery = useRecoveryCopy();
  const { t } = useTranslation(); const { language, copy } = usePublicCopy(); const { login, verifyMfa, verifyLoginPin, verifyStaffPasskey, expired } = useAuth(); const nav = useNavigate(); const {toast} = useToast();
  const pc = usePinCopy();
  const pk = passkeyLoginCopy[language];
  const routeNotice = useLocation().state?.passkeyEnrolled === true;
  const [tabNotice, setTabNotice] = useState(hasPasskeyEnrollmentNotice);
  useEffect(() => {
    if (hasPasskeyEnrollmentNotice()) { setTabNotice(true); clearPasskeyEnrollmentNotice(); }
  }, [routeNotice]);
  const passkeyEnrolled = routeNotice || tabNotice;
  const demoMode = api.API_MODE === 'demo';
  const [email,setEmail] = useState(demoMode?'mona.patient@example.com':'');
  const [password,setPassword] = useState(demoMode?'Demo!onemed1':'');
  const [challenge,setChallenge] = useState<Exclude<api.LoginResult, {kind:'session'}> | null>(null);
  const [setupSecret,setSetupSecret] = useState('');
  const [code,setCode] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const resetChallenge = () => {
    setChallenge(null);
    setSetupSecret('');
    setCode('');
    setError('');
  };
  const submit = async (e:React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (challenge?.kind === 'pin' && !/^[0-9]{6,12}$/.test(code)) {
      setError(pc.badPin);
      return;
    }
    if (challenge && challenge.kind !== 'pin' && challenge.kind !== 'passkey' && (challenge.kind !== 'mfaSetup' || setupSecret) && !/^\d{6}$/.test(code)) {
      setError(t('invalidOtp'));
      return;
    }
    setBusy(true);
    const advance = (result: api.LoginResult) => {
      setCode('');
      setPassword('');
      if (result.kind === 'session') nav('/app');
      else setChallenge(result);
    };
    try {
      if (challenge?.kind === 'passkey') {
        await verifyStaffPasskey(challenge);
        nav('/app', { replace:true });
      } else if (challenge?.kind === 'pin') {
        advance(await verifyLoginPin(challenge.token, code));
      } else if (challenge?.kind === 'mfa') {
        await verifyMfa(challenge.token, code);
        nav('/app');
      } else if (challenge?.kind === 'mfaSetup') {
        if (!setupSecret) {
          const setup = await api.beginMfaSetup(challenge.token);
          setSetupSecret(setup.secret);
        } else {
          await api.enableMfa(challenge.token, code);
          resetChallenge();
          toast(t('mfaSetupComplete'));
        }
      } else {
        advance(await login(email,password));
      }
    } catch(err:unknown) {
      const message = challenge?.kind === 'passkey' ? pk.failed : challenge?.kind === 'pin' ? err instanceof api.ApiError && err.status === 429 ? pc.limited
        : err instanceof api.ApiError && err.message === 'Incorrect sign-in PIN.' ? pc.wrong : pc.stale
        : err instanceof Error ? err.message : t('invalidCredentials');
      setError(message);
      toast(message,true);
    } finally {
      setBusy(false);
    }
  };
  return <AuthFrame title={t('welcomeBack')} description={copy.authLoginNote}>
    <form onSubmit={submit} className="auth-body">
      {passkeyEnrolled && !challenge && <p className="alert" role="status">{pk.enrolled}</p>}
      {expired && !challenge && <p className="alert amber" role="status">{copy.sessionExpired}</p>}
      {error && <div className="alert red" role="alert">{error}</div>}
      {!challenge?<>
        <Field label={t('email')}><input name="email" dir="ltr" inputMode="email" spellCheck={false} className="input" type="email" value={email} onChange={e=>setEmail(e.target.value)} required autoComplete="email"/></Field>
        <Field label={t('password')}><SecretInput name="password" className="input" value={password} onChange={e=>setPassword(e.target.value)} required autoComplete="current-password"/></Field>
        <button className="btn primary btn-block" disabled={busy} aria-busy={busy}>{busy?t('loading'):t('login')}</button>
      </>:<>
        <h2 className="form-section-title">{challenge.kind === 'passkey' ? pk.use : challenge.kind === 'pin' ? pc.title : t(challenge.kind === 'mfaSetup' ? 'setupMfa' : 'mfa')}</h2>
        {challenge.kind === 'passkey' && <p className="muted">{pk.hint}</p>}
        {challenge.kind === 'pin' && <Field label={pc.pin} hint={pc.hint}>
          <SecretInput secretKind="pin" name="loginPin" dir="ltr" className="input" minLength={6} maxLength={12}
            inputMode="numeric" autoComplete="off" required value={code} onChange={e=>setCode(pinDigits(e.target.value))}/>
        </Field>}
        {challenge.kind === 'mfaSetup' && setupSecret && (
          <p className="muted">{t('mfaSetupHint')} <code><bdi dir="ltr">{setupSecret}</bdi></code></p>
        )}
        {(challenge.kind === 'mfa' || (challenge.kind === 'mfaSetup' && setupSecret)) && (
          <Field label={t('mfaCode')}>
            <input name="verificationCode" dir="ltr" className="input" maxLength={6} inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/>
          </Field>
        )}
        <button className="btn primary btn-block" disabled={busy} aria-busy={busy}>
          {busy ? t('loading') : challenge.kind === 'passkey' ? pk.use : challenge.kind === 'pin' ? pc.submit : t(challenge.kind === 'mfa' ? 'verifyOtp' : setupSecret ? 'enableMfa' : 'setupMfa')}
        </button>
        <button type="button" className="btn sm" disabled={busy} onClick={resetChallenge}>{t('cancel')}</button>
      </>}
      {demoMode && <p className="public-disclosure" role="note"><AlertTriangle size={16} aria-hidden="true"/>{copy.demoLogin}</p>}
      <p><Link className="btn outline btn-block" to="/request-account-recovery">{recovery.formHelp}</Link></p>
      <div className="login-links"><Link to="/register">{t('signup')}</Link><Link to="/privacy">{t('privacyPolicy')}</Link></div>
    </form>
  </AuthFrame>;
}

export { FulfillmentPage } from './fulfillment';
