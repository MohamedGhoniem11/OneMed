import { useState, act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../i18n';
import { Field } from './ui';
import { SecretInput } from './SecretInput';

function Fixture() {
  const [password,setPassword]=useState('Synthetic only');
  return <form onSubmit={e => { e.preventDefault(); throw Error('Reveal button submitted'); }}>
    <Field label="Example" hint="Local hint"><SecretInput name="example" autoComplete="current-password"
      required value={password} onChange={e=>setPassword(e.target.value)}/></Field>
    <Field label="Code"><SecretInput secretKind="pin" inputMode="numeric" value="000000" onChange={()=>{}}/></Field>
    <button type="button" onClick={()=>setPassword('')}>Clear</button>
  </form>;
}
describe('native password visibility toggle',()=>{
  let host:HTMLDivElement, root:ReturnType<typeof createRoot>;
  beforeEach(async ()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    setLang('en'); host=document.createElement('div'); document.body.append(host); root=createRoot(host);
    await act(async ()=>root.render(<Fixture/>));
  });
  afterEach(async ()=>{await act(async ()=>root.unmount()); host.remove(); setLang('en'); vi.unstubAllGlobals();});
  it('keeps the label, hint, native value and autocomplete; never submits or alters a sibling PIN',async ()=>{
    const [password,pin]=host.querySelectorAll('input');
    const visible=()=>host.querySelector<HTMLButtonElement>('[aria-controls="'+password.id+'"]')!;
    expect(password.labels?.[0]?.textContent).toBe('Example');
    expect(document.getElementById(password.getAttribute('aria-describedby')!)?.textContent).toBe('Local hint');
    expect(password.autocomplete).toBe('current-password');
    expect([password.type,pin.type]).toEqual(['password','password']);
    await act(async ()=>visible().click());
    expect([password.type,pin.type]).toEqual(['text','password']);
    expect(password.value).toBe('Synthetic only');
    expect(visible().getAttribute('aria-label')).toBe('Hide password');
    await act(async ()=>{window.dispatchEvent(new Event('pagehide'));});
    expect(password.type).toBe('password');
    await act(async ()=>visible().click());
    await act(async ()=>host.querySelector<HTMLButtonElement>('button:last-child:not([aria-controls])')!.click());
    expect(password.type).toBe('password');
    expect(password.value).toBe('');
  });
  it('names the per-field controls in Arabic',async ()=>{
    await act(async ()=>setLang('ar'));
    expect(host.querySelector('button[aria-label="إظهار كلمة المرور"]')).not.toBeNull();
    const button=host.querySelector<HTMLButtonElement>('button[aria-label="إظهار رمز الدخول"]')!;
    await act(async ()=>button.click());
    expect(button.getAttribute('aria-label')).toBe('إخفاء رمز الدخول');
    expect(host.querySelector('input[inputmode=numeric]')?.getAttribute('type')).toBe('text');
  });
});
