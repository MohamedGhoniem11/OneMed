import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { setLang } from '../i18n';
import { PatientConsents } from './patient';
import type { ConsentRecipient, PatientConsentGrant } from '../api/patient-consent-model';

const api = vi.hoisted(()=>({listPatientConsents:vi.fn(),searchConsentRecipients:vi.fn(),grantConsent:vi.fn(),revokeConsentApi:vi.fn()}));
vi.mock('../api/client',()=>({API_MODE:'api',...api}));
vi.mock('../auth/AuthContext',()=>({useAuth:()=>({session:{user:{uid:'fixture-owner',role:'patient'}}})}));

const doctor: ConsentRecipient = {granteeType:'doctor',kind:'doctor',granteeId:'fixture-doc',name:'Fixture clinician',detail:'Fixture clinic',scopes:['records','prescriptions']};
const hospital:ConsentRecipient = {granteeType:'institution',kind:'hospital',granteeId:'fixture-hospital',name:'مستشفى اختباري',scopes:['records']};
const laboratory:ConsentRecipient = {granteeType:'institution',kind:'laboratory',granteeId:'fixture-lab',name:'مختبر اختباري',scopes:['records']};
const expiry = '2095-04-12T14:30';
describe('new consent in the patient portal',()=>{
  let host:HTMLDivElement;
  let root:Root;
  beforeEach(()=>{
    vi.resetAllMocks(); api.listPatientConsents.mockResolvedValue([]);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    host=document.createElement('div'); document.body.append(host); root=createRoot(host);
  });
  afterEach(async()=>{
    await act(async()=>root.unmount()); host.remove();
    await setLang('en'); vi.unstubAllGlobals(); vi.restoreAllMocks();
  });
  async function open(lang:'ar'|'en'='en') {
    await act(async()=>{ await setLang(lang); root.render(<MemoryRouter><ToastProvider><PatientConsents/></ToastProvider></MemoryRouter>); });
    await click(button(lang==='en'?'New consent':'موافقة جديدة'));
    expect(api.searchConsentRecipients).not.toHaveBeenCalled();
  }
  const find = <T extends Element>(selector:string) => {
    const el=host.querySelector<T>(selector); if (!el) throw Error('Missing '+selector); return el;
  };
  const input=(selector:string)=>find<HTMLInputElement>(selector);
  const button=(label:string,selector='button')=>{
    const b=Array.from(host.querySelectorAll<HTMLButtonElement>(selector)).find(el=>el.textContent===label);
    if(!b) throw Error('Missing '+label); return b;
  };
  const click=(el:HTMLElement) => act(async()=>el.click());
  const fill=async(el:HTMLInputElement|HTMLSelectElement,value:string)=>{
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value')!.set!.call(el,value);
    await act(async()=>el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input',{bubbles:true})));
  };
  const search = async(kind:'doctor'|'institution',query:string,lang:'ar'|'en'='en')=>{
    await fill(find<HTMLSelectElement>('.consent-search select'),kind);
    await fill(input('input[type=search]'),query);
    await click(button(lang==='en'?'Find recipient':'البحث عن مستلِم'));
  };
  async function finishFields(reason:string) {
    await fill(input('.consent-grant-details input[dir=auto]'),reason);
    await fill(input('input[type=datetime-local]'),expiry);
  }
  it('reviews only the chosen doctor, purpose, scope and local expiry; cancel does not grant and double confirmation submits once',async()=>{
    api.searchConsentRecipients.mockResolvedValue([doctor]);
    let complete!:()=>void;
    api.grantConsent.mockImplementation(()=>new Promise(resolve=>{complete=()=>resolve({});}));
    await open();
    expect(button('Find recipient').disabled).toBe(true);
    await search('doctor',' Fixture ');
    expect(api.searchConsentRecipients).toHaveBeenCalledExactlyOnceWith('doctor','Fixture',expect.any(AbortSignal));
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
    await click(input('input[type=radio]'));
    const boxes=[...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
    expect(boxes.every(b=>!b.checked)).toBe(true);
    expect(button('Review consent').disabled).toBe(true);
    await click(input('input[value=prescriptions]'));
    await finishFields('  Synthetic follow-up  ');
    await click(button('Review consent'));
    const dialog = find<HTMLDivElement>('[role=dialog]');
    expect(dialog.textContent).toContain('Fixture clinician');
    expect(dialog.textContent).toContain('Synthetic follow-up');
    expect(dialog.querySelector('dd .patient-scope-list')?.textContent).toBe('Prescriptions');
    expect(dialog.querySelector('time')?.dateTime).toBe(new Date(expiry).toISOString());
    expect(document.activeElement).toBe(button('Cancel','[role=dialog] button'));
    await click(button('Cancel'));
    expect(api.grantConsent).not.toHaveBeenCalled();
    await click(button('Review consent'));
    const confirm=button('Give consent','[role=dialog] button');
    await act(async()=>{confirm.click();confirm.click();});
    const payload:PatientConsentGrant={granteeType:'doctor',granteeId:'fixture-doc',scope:['prescriptions'],purpose:'Synthetic follow-up',expiresAt:new Date(expiry).toISOString()};
    expect(api.grantConsent).toHaveBeenCalledExactlyOnceWith(payload);
    expect(confirm.disabled).toBe(true);
    api.listPatientConsents.mockResolvedValueOnce([{id:'fixture-grant',...payload,granteeName:doctor.name,granteeKind:'doctor',status:'active'}]);
    await act(async()=>complete());
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(find('table tbody').textContent).toContain('Synthetic follow-up');
  });

  it('explains hospital and lab limits in Arabic, clears old selections when switching, and requires a separate revoke confirmation',async()=>{
    api.searchConsentRecipients.mockResolvedValue([hospital,laboratory]);
    await open('ar'); await search('institution','اختباري','ar');
    await click(input('input[value=fixture-hospital]'));
    expect(find('.consent-policy').textContent).toContain('المكلّفين حاليًا برعايتك');
    await click(input('input[value=records]')); await finishFields('زيارة تجريبية');
    await click(input('input[value=fixture-lab]'));
    expect(input('input[value=records]').checked).toBe(false);
    expect(host.querySelector('input[value=prescriptions]')).toBeNull();
    expect(input('.consent-grant-details input[dir=auto]').value).toBe('');
    expect(find('.consent-policy').textContent).toContain('النتائج الصادرة عن مختبرهم');
    await click(input('input[value=records]')); await finishFields('مراجعة النتيجة');
    await click(button('مراجعة الموافقة'));
    expect(find('[role=dialog] .patient-scope-list').textContent).toBe('السجلات الطبية');
    expect(find('[role=dialog]').textContent).not.toContain(hospital.name);
    const grant={id:'fixture-grant',granteeType:'institution',granteeId:laboratory.granteeId,granteeKind:'laboratory',granteeName:laboratory.name,
      purpose:'مراجعة النتيجة',scope:['records'],expiresAt:new Date(expiry).toISOString(),status:'active'};
    api.listPatientConsents.mockResolvedValueOnce([grant]);
    await click(button('منح الموافقة','[role=dialog] button'));
    expect(api.grantConsent).toHaveBeenCalledExactlyOnceWith({granteeType:'institution',granteeId:'fixture-lab',scope:['records'],purpose:grant.purpose,expiresAt:grant.expiresAt});
    await click(find('table tbody button'));
    const dlg=find('[role=dialog]');
    expect(dlg.textContent).toContain(laboratory.name);
    expect(dlg.textContent).toContain('الموافقات الأخرى');
    expect(api.revokeConsentApi).not.toHaveBeenCalled();
    await click(dlg.querySelector<HTMLButtonElement>('.modal-foot .danger')!);
    expect(api.revokeConsentApi).toHaveBeenCalledExactlyOnceWith('fixture-grant',expect.any(String));
  });

  it('ignores a stale directory response after changing type, does not select ambiguous identities, and recovers after a search failure',async()=>{
    let resolve!:(rows:ConsentRecipient[])=>void;
    api.searchConsentRecipients.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
    await open(); await search('doctor','Fixture');
    const signal=api.searchConsentRecipients.mock.calls[0][2] as AbortSignal;
    await fill(find<HTMLSelectElement>('.consent-search select'),'institution');
    expect(signal.aborted).toBe(true);
    await act(async()=>resolve([doctor]));
    expect(host.textContent).not.toContain(doctor.name);
    api.searchConsentRecipients.mockRejectedValueOnce(new Error('synthetic transport'))
      .mockResolvedValueOnce([hospital,{...hospital,granteeId:'fixture-other'}]);
    await fill(input('input[type=search]'),'Fixture');
    await click(button('Find recipient'));
    expect(find('[role=alert]').textContent).toContain('Try again');
    await click(button('Find recipient'));
    expect([...host.querySelectorAll<HTMLInputElement>('input[type=radio]')].map(r=>r.disabled)).toEqual([true,true]);
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
    expect(api.grantConsent).not.toHaveBeenCalled();
  });


  it('puts older active grants before closed history and avoids rendering the entire history at once',async()=>{
    const historic=Array.from({length:205},(_,i)=>({id:'old-'+i,granteeId:'fixture-'+i,granteeType:'doctor',granteeName:'Archived '+i,
      purpose:'Closed synthetic visit',scope:['records'],status:'expired',expiresAt:'2000-01-01T00:00:00Z'}));
    api.listPatientConsents.mockResolvedValueOnce([...historic,{id:'active-older',granteeId:doctor.granteeId,granteeName:doctor.name,
      granteeType:'doctor',purpose:'Still active',scope:['records'],status:'active',expiresAt:new Date(expiry).toISOString()}]);
    await act(async()=>{await setLang('en');root.render(<MemoryRouter><ToastProvider><PatientConsents/></ToastProvider></MemoryRouter>);});
    expect(host.querySelectorAll('table tbody tr')).toHaveLength(25);
    expect(find('table tbody tr').textContent).toContain('Still active');
    await click(button('Show more consents'));
    expect(host.querySelectorAll('table tbody tr')).toHaveLength(50);
    await click(find('table tbody tr button'));
    expect(find('[role=dialog]').textContent).toContain('Still active');
  });

  it('rejects past expiry on review and an expiry that passes before confirmation',async()=>{
    api.searchConsentRecipients.mockResolvedValue([doctor]);
    await open(); await search('doctor','Fixture'); await click(input('input[type=radio]')); await click(input('input[value=records]'));
    await finishFields('Synthetic purpose');
    await fill(input('input[type=datetime-local]'),'2000-01-01T00:00');
    await click(button('Review consent'));
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(input('input[type=datetime-local]').getAttribute('aria-invalid')).toBe('true');
    await fill(input('input[type=datetime-local]'),expiry); await click(button('Review consent'));
    vi.spyOn(Date,'now').mockReturnValue(new Date(expiry).getTime()+1);
    await click(button('Give consent'));
    expect(api.grantConsent).not.toHaveBeenCalled();
    expect(find('[role=alert]').textContent).toContain('future');
  });
});
