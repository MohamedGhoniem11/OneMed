import React, { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../i18n';
import { ToastProvider } from '../../components/ui';
import { ConsentQrPage } from '../consent-qr';
import { PrivacyPage, TermsPage } from '../legal';
import { Login, Register } from '../public';
import { Landing } from './Landing';
import { NotFoundPage } from './NotFoundPage';

const actor = vi.hoisted(() => ({
  role: null as 'patient' | null, expired: false, login: vi.fn(), register: vi.fn(), resolve: vi.fn(), accept: vi.fn(),
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ session: actor.role ? { user: { uid:'synthetic-owner', role: actor.role } } : null,
    expired: actor.expired, login: actor.login, register: actor.register }),
}));
vi.mock('../../api/client', () => ({
  API_MODE: 'rest', resolveConnection: actor.resolve, acceptConnection: actor.accept,
}));

function inputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
const exampleReference = 'synthetic-connection-fixture-private';
const submit = (form: HTMLFormElement) => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

describe('Plan 11 public frame and consent-safe presentation', () => {
  let host: HTMLElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await act(async () => setLang('en'));
    actor.role = null;
    actor.expired = false;
    actor.login.mockReset().mockResolvedValue({ kind: 'session' });
    actor.register.mockReset();
    const expiresAt = new Date(Date.now()+900_000).toISOString();
    const scope = ['records'], purpose = 'Synthetic visit';
    actor.resolve.mockReset().mockResolvedValue({ valid:true,doctorName:'Synthetic clinician',scope,purpose,expiresAt,accepted:false });
    actor.accept.mockReset().mockResolvedValue({consent:{id:'fixture-consent',patientId:'synthetic-owner',granteeType:'doctor',
      scope,purpose,expiresAt,status:'active'}});
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  const render = (element: ReactNode) => act(async () => root.render(<MemoryRouter>
    <ToastProvider><Routes><Route path="/" element={element}/><Route path="/app" element={<h1>Portal fixture</h1>}/></Routes></ToastProvider>
  </MemoryRouter>));

  it('shows the real Emergency Details preview, with no links, controls, personal names or network side effects within the demo', async () => {
    await render(<Landing/>);
    const demo = host.querySelector('[data-testid="public-emergency-demo"]')!;
    expect(demo.querySelector('.medical-id')).not.toBeNull();
    expect(demo.textContent).toContain('Example');
    expect(demo.textContent).toContain('O+');
    expect(demo.querySelector('a,button,input,iframe')).toBeNull();
    expect(demo.textContent).not.toContain('Synthetic clinician');
    expect(host.querySelectorAll('main, h1')).toHaveLength(2);
    expect(host.querySelector('a[href="/register"]')).not.toBeNull();
    expect(actor.resolve).not.toHaveBeenCalled();
  });

  it('does not brand the configured portal as a demo in either language, and keeps the clinical limits visible', async () => {
    for (const lang of ['en','ar'] as const) {
      await act(async () => setLang(lang));
      for (const page of [<Landing/>, <Login/>, <Register/>, <PrivacyPage/>, <TermsPage/>]) {
        await render(page);
        expect(host.textContent).not.toMatch(/\bdemo(?:nstration)?\b|\bacademic\b|عرض أكاديمي|العرض الأكاديمي|عرض تجريبي/i);
      }
      expect(host.textContent).toContain(lang === 'en' ? 'First-aid information does not replace professional help.' : 'معلومات الإسعافات الأولية ليست بديلاً عن المساعدة المتخصصة.');
      expect(host.textContent).toContain(lang === 'en' ? 'Do not enter real patient data' : 'لا تُدخل بيانات مرضى حقيقيين');
    }
  });

  it('keeps platform admin provisioning separate, and deliberate invalid submission focuses the first patient field', async () => {
    await render(<Register/>);
    const role = host.querySelector<HTMLSelectElement>('select[name="role"]')!;
    expect(role.labels?.[0].textContent).toBe('Role');
    await act(async () => {
      role.value = 'admin';
      role.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(document.getElementById(role.getAttribute('aria-describedby')!)?.textContent).toContain('System administrator accounts are provisioned separately');
    expect(host.querySelector('input')).toBeNull(); // Never collect a public application for the platform administrator role.
    expect(host.querySelector('button[type="submit"]')).toBeNull();
    await act(async () => void submit(host.querySelector('form')!));
    expect(actor.register).not.toHaveBeenCalled();
    await act(async () => { role.value='patient'; role.dispatchEvent(new Event('change',{bubbles:true})); });
    await act(async () => void submit(host.querySelector('form')!));
    const name = host.querySelector('[name="nameEn"]');
    expect(document.activeElement).toBe(name);
    expect(name?.getAttribute('aria-invalid')).toBe('true');
    expect(host.querySelectorAll('.back-btn')).toHaveLength(1);
    expect(actor.register).not.toHaveBeenCalled();
  });

  it('preserves ordinary sign-in submission and the existing private app destination', async () => {
    await render(<Login/>);
    await act(async () => {
      inputValue(host.querySelector<HTMLInputElement>('input[name="email"]')!, 'fixture@example.com');
      inputValue(host.querySelector<HTMLInputElement>('input[name="password"]')!, 'synthetic-only-input');
    });
    await act(async () => void submit(host.querySelector('form')!));
    expect(actor.login).toHaveBeenCalledWith('fixture@example.com', 'synthetic-only-input');
    expect(host.textContent).toContain('Portal fixture');
  });

  it('makes the legal language control usable from direct entry and promises no deletion deadline', async () => {
    await render(<PrivacyPage/>);
    expect(host.textContent).toContain('Recording a deletion request does not delete records.');
    expect(host.textContent).not.toContain('within 30 days');
    const locale = host.querySelector<HTMLButtonElement>('.public-locale')!;
    await act(async () => locale.click());
    expect(document.documentElement.dir).toBe('rtl');
    expect(host.querySelector('h1')?.textContent).toBe('سياسة الخصوصية');
    expect(host.textContent).toContain('تسجيل طلب الحذف لا يحذف السجلات.');
  });

  it('keeps visible auth labels, numeric and phone keyboards, and the same login action at narrow widths', async () => {
    await render(<Landing/>);
    const signIn = [...host.querySelectorAll('.public-header-sign-in, .public-hero-sign-in')];
    expect(signIn.map(item => item.getAttribute('href'))).toEqual(['/login','/login']);
    await render(<Register/>);
    const form = host.querySelector('form')!;
    const email = form.querySelector<HTMLInputElement>('input[name="email"]')!;
    const phone = form.querySelector<HTMLInputElement>('input[name="phone"]')!;
    expect(email.type).toBe('email');
    expect(email.inputMode).toBe('email');
    expect(email.labels?.length).toBe(1);
    expect(phone.type).toBe('tel');
    expect(phone.inputMode).toBe('tel');
    expect(phone.dir).toBe('ltr');
    expect(phone.labels?.length).toBe(1);
    expect(phone.getAttribute('placeholder')).toBeNull();
  });

  it('gives the localized terminal page the same ordinary Home destination, without any account action', async () => {
    await render(<NotFoundPage/>);
    expect(host.querySelector('h1')?.textContent).toBe('404');
    expect(host.querySelector('main a[href="/"]')?.textContent).toBe('Home');
    await act(async () => host.querySelector<HTMLButtonElement>('.public-locale')!.click());
    expect(host.querySelector('main')?.textContent).toContain('الصفحة غير موجودة');
    expect(host.querySelector('main a[href="/"]')).not.toBeNull();
    expect(actor.login).not.toHaveBeenCalled();
  });

  it('registers a doctor with professional details and no family contact or patient demographics', async () => {
    actor.register.mockResolvedValue({ requiresOtp: false });
    await render(<Register/>);
    const form=()=>host.querySelector<HTMLFormElement>('form')!;
    const fill=(name:string,value:string)=>inputValue(form().querySelector<HTMLInputElement>('[name="'+name+'"]')!,value);
    await act(async()=>{ const role=form().querySelector<HTMLSelectElement>('[name=role]')!; role.value='doctor'; role.dispatchEvent(new Event('change',{bubbles:true})); });
    await act(async()=>{fill('nameEn','Farida Amin');fill('nameAr','فريدة أمين');fill('email','doctor-ui@onemed.example');fill('phone','01000000012');fill('password','Synthetic-Only-Strong');submit(form());});
    expect(host.textContent).toContain('Step 2 of 3');
    expect(form().querySelector('[name=emergencyPhone]')).toBeNull();
    expect(form().querySelector('[name=nationalId]')).toBeNull();
    await act(async()=>{submit(form());});
    expect(form().querySelector('[name=specialty]')?.getAttribute('aria-invalid')).toBe('true');
    expect(form().querySelector('[name=licenseNumber]')?.getAttribute('aria-invalid')).toBe('true');
    await act(async()=>{fill('specialty','Cardiology');fill('licenseNumber','DEMO-DOC-701');fill('city','Giza');fill('clinicName','Test Clinic 24');submit(form());});
    expect(host.textContent).toContain('Test Clinic 24');
    await act(async()=>{submit(form());});
    const payload=actor.register.mock.calls[0][0];
    expect(payload).toMatchObject({role:'doctor',doctor:{specialty:'Cardiology',licenseNumber:'DEMO-DOC-701',city:'Giza',clinicName:'Test Clinic 24'}});
    expect(payload).not.toHaveProperty('patient');
    expect(payload).not.toHaveProperty('emergencyContact');
  });

  it('leaves demographics blank, requires sex and city explicitly, and submits no guessed blood group', async () => {
    actor.register.mockResolvedValue({ requiresOtp: false });
    await render(<Register/>);
    const form = () => host.querySelector<HTMLFormElement>('form')!;
    const fill = (name: string, value: string) => inputValue(form().querySelector<HTMLInputElement>(`input[name="${name}"]`)!, value);
    const pick = (select: HTMLSelectElement, value: string) => {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    await act(async () => {
      fill('nameEn','Synthetic Registration');
      fill('nameAr','حساب تجريبي');
      fill('email','registration-ui@example.com');
      fill('phone','01000000001');
      fill('password','synthetic-only-password');
      submit(form());
    });
    await act(async () => {
      inputValue(form().querySelector<HTMLInputElement>('input[dir="rtl"]')!, 'Synthetic Contact');
      fill('emergencyPhone','01000000002');
      pick(form().querySelector<HTMLSelectElement>('select')!, 'Sibling');
      submit(form());
    });
    const blood = form().querySelector<HTMLSelectElement>('select[name="bloodGroup"]')!;
    const gender = form().querySelector<HTMLSelectElement>('select[name="gender"]')!;
    expect(blood.value).toBe('');
    expect(gender.value).toBe('');
    expect(form().querySelector<HTMLInputElement>('input[name="city"]')?.value).toBe('');
    await act(async () => {
      fill('nationalId','29001010100000');
      fill('dateOfBirth','1990-01-10');
      submit(form());
    });
    expect(gender.getAttribute('aria-invalid')).toBe('true');
    expect(form().querySelector<HTMLInputElement>('input[name="city"]')?.getAttribute('aria-invalid')).toBe('true');
    await act(async () => { pick(gender,'female'); fill('city','Fixture City'); submit(form()); });
    expect(form().textContent).toContain('Not recorded');
    await act(async () => { submit(form()); });
    const payload = actor.register.mock.calls[0][0];
    expect(payload).toMatchObject({nameEn:'Synthetic Registration',nameAr:'حساب تجريبي'});
    expect(payload).not.toHaveProperty('name');
    expect(payload.patient).toMatchObject({ gender:'female', city:'Fixture City' });
    expect(payload.patient).not.toHaveProperty('bloodGroup');
  });

  it('states that a session has ended in both languages without requiring a new code', async () => {
    actor.expired = true;
    await render(<Login/>);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Your session ended. Sign in again to continue.');
    await act(async () => setLang('ar'));
    expect(host.querySelector('[role="status"]')?.textContent).toBe('انتهت جلستك. سجّل الدخول مرة أخرى للمتابعة.');
    expect(host.querySelector('input[name="verificationCode"]')).toBeNull();
  });

  it('tells signed-out QR visitors to reopen the original link without putting its capability in the login destination', async () => {
    await render(<ConsentQrPage token={exampleReference}/>);
    expect(host.textContent).toContain('After signing in, reopen the original QR link.');
    expect(host.querySelector('.public-consent a[href="/login"]')).not.toBeNull();
    expect(host.innerHTML).not.toContain(exampleReference);
    const grant = [...host.querySelectorAll('button')].find(button => button.textContent === 'Grant consent');
    expect(grant?.disabled).toBe(true);
    expect(actor.accept).not.toHaveBeenCalled();
  });

  it('does not echo the private consent reference in an ordinary authorized render or an error, and accepts only upon the existing action', async () => {
    actor.role = 'patient';
    await render(<ConsentQrPage token={exampleReference}/>);
    expect(actor.resolve).toHaveBeenCalledWith(exampleReference);
    expect(host.textContent).toContain('Synthetic clinician');
    expect(host.textContent).toContain('Medical records');
    expect(host.textContent).toContain('Synthetic visit');
    expect(host.innerHTML).not.toContain(exampleReference);
    expect(actor.accept).not.toHaveBeenCalled();
    const grant = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Grant consent')!;
    await act(async () => grant.click());
    expect(actor.accept).toHaveBeenCalledExactlyOnceWith(exampleReference);

    actor.resolve.mockRejectedValueOnce(new Error('fixture ' + exampleReference + '-other'));
    await render(<ConsentQrPage token={exampleReference + '-other'}/>);
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(host.textContent).not.toContain(exampleReference);
  });

  it('does not substitute records or imply consent when the request is incomplete or already used', async () => {
    actor.role = 'patient';
    const details = { valid:true,doctorName:'Synthetic clinician',purpose:'Synthetic visit',expiresAt:new Date(Date.now()+60_000).toISOString() };
    actor.resolve.mockResolvedValueOnce({...details,scope:[],accepted:false});
    await render(<ConsentQrPage token={exampleReference}/>);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('new request');
    expect(host.querySelector('.public-consent button')).toBeNull();
    actor.resolve.mockResolvedValueOnce({...details,scope:['records'],accepted:true});
    await render(<ConsentQrPage token={exampleReference+'-second'}/>);
    expect(host.textContent).toContain('already been used');
    expect(host.querySelector('.public-consent .badge')).toBeNull();
    expect(host.querySelector('.public-consent a[href="/app/patient/consents"]')).not.toBeNull();
    expect(actor.accept).not.toHaveBeenCalled();
  });
});
