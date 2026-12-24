import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {setLang} from '../../../i18n';
import {RecoveryRequestPanel} from './RecoveryRequestPanel';
import type {Account,RecoveryRequest} from './api';

const api=vi.hoisted(()=>({adminApi:vi.fn()}));vi.mock('../../../api/admin',()=>api);
const account:Account={id:'fixture-user',name:'Fixture owner',email:'fixture@synthetic.example',role:'patient',status:'active',
  institutionId:null,organizationAdmin:false,createdAt:null,lastLoginAt:null};
const request:RecoveryRequest={id:'request-fixture',email:account.email,kind:'both',state:'pending',createdAt:'2026-12-24T12:00:00Z',updatedAt:'2026-12-24T12:00:00Z',account};
describe('admin recovery inbox',()=>{
  let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
  const button=(label:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===label)!;
  const click=async(label:string)=>act(async()=>button(label).click());
  const field=(name:string)=>document.getElementById([...host.querySelectorAll('label')].find(l=>l.textContent===name)!.htmlFor) as HTMLInputElement|HTMLSelectElement;
  const enter=async(name:string,v:string)=>{
    const el=field(name);
    await act(async()=>{Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value')!.set!.call(el,v);el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));});
  };
  beforeEach(async()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);setLang('en');api.adminApi.mockReset();
    host=document.createElement('div');document.body.append(host);root=createRoot(host);
    await act(async()=>root.render(<RecoveryRequestPanel viewer="fixture-admin"/>));
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();setLang('en');});
  it('loads inbox only when opened, requires independent identity verification and admin password for issuing an owner reset link',async()=>{
    const token='r'.repeat(43);
    api.adminApi.mockImplementation(async(path)=>path.endsWith('/password-reset')?{acceptPath:'/reset-password#token='+token,expiresAt:'2099-01-01T00:00:00Z',delivery:'manual'}:{requests:[request],nextCursor:null});
    expect(api.adminApi).not.toHaveBeenCalled();await click('Review recovery requests');
    expect(api.adminApi.mock.lastCall?.[0]).toBe('/admin/accounts/recovery-requests?state=pending&limit=20');
    await click('Review request');
    expect(button('Create password reset link').disabled).toBe(true);
    expect(button('Create PIN reset link').disabled).toBe(true);
    await act(async()=>host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    await click('Create password reset link');
    await enter('Reason for recovery','owner_request');await enter('Your administrator password','Synthetic proof');
    await click('Create password reset link');
    expect(api.adminApi.mock.lastCall).toEqual(['/admin/accounts/password-reset',expect.objectContaining({body:{accountId:account.id,reason:'owner_request',currentPassword:'Synthetic proof'}})]);
    expect(host.querySelector<HTMLInputElement>('dialog input[readonly]')?.value).toBe(location.origin+'/reset-password#token='+token);
    await click('Done');expect(host.querySelector('dialog input[readonly]')).toBeNull();
    expect(host.querySelector('dialog')?.textContent).toContain('Review request');
    await click('Mark as handled');await click('Confirm');
    // The mock did not acknowledge the decision: UI must not pretend it succeeded.
    expect(host.textContent).toContain('Could not confirm the status change');
  });
  it('permits dismissing an unmatched request without exposing any credential actions',async()=>{
    api.adminApi.mockImplementation(async path=>path.endsWith('/review')?{request:{...request,account:null,state:'dismissed'}}:{requests:[{...request,account:null}],nextCursor:null});
    await click('Review recovery requests');await click('Review request');
    expect(button('Create password reset link')).toBeUndefined();
    expect(host.textContent).toContain('No unique matching account');
    await click('Dismiss request');await click('Confirm');
    expect(api.adminApi.mock.calls.find(([path])=>path.endsWith('/review'))?.[1]).toEqual(expect.objectContaining({body:{requestId:request.id,decision:'dismissed'}}));
    expect(host.textContent).toContain('Request status updated');
  });
});
