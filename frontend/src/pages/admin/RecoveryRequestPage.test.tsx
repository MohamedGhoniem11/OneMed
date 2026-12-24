import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {setLang} from '../../i18n';
import {RecoveryRequestPage} from './RecoveryRequestPage';
import {ApiError,lookupRecoveryRequest,submitRecoveryRequest} from '../../api/client';

vi.mock('../../api/client',async importOriginal=>({
  ...await importOriginal<typeof import('../../api/client')>(),
  submitRecoveryRequest:vi.fn(),lookupRecoveryRequest:vi.fn(),
}));
const submit=vi.mocked(submitRecoveryRequest), lookup=vi.mocked(lookupRecoveryRequest);
const code='r'.repeat(43);
describe('Public account recovery request',()=>{
  let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
  const field=(name:string)=>host.querySelector<HTMLInputElement|HTMLSelectElement>('[name="'+name+'"]')!;
  async function enter(name:string,value:string) {
    const el=field(name);
    await act(async()=>{Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value')!.set!.call(el,value);
      el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));});
  }
  const send=(i=0)=>act(async()=>host.querySelectorAll('form')[i].dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  beforeEach(async()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);setLang('en');submit.mockReset().mockResolvedValue(code);lookup.mockReset().mockResolvedValue('received');
    host=document.createElement('div');document.body.append(host);root=createRoot(host);
    await act(async()=>root.render(<MemoryRouter><RecoveryRequestPage/></MemoryRouter>));
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();setLang('en');});
  it('sends only account email and selected credential, shows private generic reference, allows status lookup',async()=>{
    await enter('recoveryEmail','someone@synthetic.example');await enter('recoveryKind','both');await send();
    expect(submit).toHaveBeenCalledExactlyOnceWith('someone@synthetic.example','both',expect.any(AbortSignal));
    expect(host.textContent).toContain('Request received');expect(host.textContent).not.toContain('someone@synthetic.example');
    expect(host.querySelector('input[readonly]')?.getAttribute('value')).toBe(code);
    expect(location.href).not.toContain(code);expect(JSON.stringify(localStorage)+JSON.stringify(sessionStorage)).not.toContain(code);
    expect(host.querySelector('input[type=password]')).toBeNull();
    await send();
    expect(lookup).toHaveBeenCalledExactlyOnceWith(code,expect.any(AbortSignal));
    expect(host.textContent).toContain('waiting for review');
    lookup.mockResolvedValue('closed');await send();
    expect(host.textContent).toContain('does not confirm that your identity was verified');
    expect(host.querySelector('a[href^="/reset-"]')).toBeNull();
    await act(async()=>window.dispatchEvent(new Event('pagehide')));
    expect(host.innerHTML).not.toContain(code);
  });
  it('makes throttling clear and renders request controls in Arabic',async()=>{
    submit.mockRejectedValueOnce(new ApiError(429,'private failure'));
    await act(async()=>setLang('ar'));
    expect(host.textContent).toContain('طلب استرداد الحساب');
    await enter('recoveryEmail','someone@synthetic.example');await send();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('طلبات كثيرة');
    expect(host.textContent).not.toContain('private failure');
  });
});
