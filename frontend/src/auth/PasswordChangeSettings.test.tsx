import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, changeMyPassword } from '../api/client';
import { ToastProvider } from '../components/ui';
import { setLang } from '../i18n';
import { PasswordChangeSettings } from './PasswordChangeSettings';

vi.mock('../api/client', async importOriginal => ({
  ...await importOriginal<typeof import('../api/client')>(),
  changeMyPassword:vi.fn(),
}));

const change = vi.mocked(changeMyPassword);
const password = 'Current synthetic password!';
const next = 'New synthetic password!';

describe('Account password change', () => {
  let host: HTMLDivElement;
  let root: Root;
  const form = () => host.querySelector('form')!;
  const fields = () => [...host.querySelectorAll<HTMLInputElement>('input')];
  const button = (copy: string) => [...host.querySelectorAll('button')].find(b => b.textContent === copy)!;
  const click = (copy: string) => act(async () => button(copy).click());
  const submit = () => form().dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  const fill = (index: number, value: string) => {
    const input=fields()[index];
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  };
  const fillAll = (confirm = next) => act(async () => { fill(0,password); fill(1,next); fill(2,confirm); });

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    change.mockReset();
    setLang('en');
    host=document.createElement('div');
    document.body.appendChild(host);
    root=createRoot(host);
    await act(async () => root.render(<ToastProvider><PasswordChangeSettings/></ToastProvider>));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('opens a labelled and masked form, links the hint and warning, and clears the fields on cancel', async () => {
    expect(fields()).toHaveLength(0);
    await click('Change password');
    expect(document.activeElement).toBe(fields()[0]);
    expect(fields().map(field=>[field.labels?.[0]?.textContent,field.type,field.autocomplete])).toEqual([
      ['Current password','password','current-password'],
      ['New password','password','new-password'],
      ['Confirm new password','password','new-password'],
    ]);
    expect(document.getElementById(fields()[1].getAttribute('aria-describedby')!)?.textContent).toContain('12 to 100 characters');
    expect(document.getElementById(form().getAttribute('aria-describedby')!)?.textContent).toContain('all devices');
    await fillAll();
    await click('Cancel');
    expect(document.activeElement).toBe(button('Change password'));
    await click('Change password');
    expect(fields().map(field=>field.value)).toEqual(['','','']);
    expect(change).not.toHaveBeenCalled();
  });

  it('keeps the user in the form and focuses a mismatch without submitting; rejects outer whitespace', async () => {
    await click('Change password');
    await fillAll('Different synthetic password!');
    await act(async () => void submit());
    expect(host.querySelector('[role=alert]')?.textContent).toBe('The new passwords don’t match.');
    expect(document.activeElement).toBe(fields()[2]);
    expect(change).not.toHaveBeenCalled();
    await act(async () => { fill(1,' '+next); fill(2,' '+next); });
    await act(async () => void submit());
    expect(host.querySelector('[role=alert]')?.textContent).toBe('Remove any spaces at the start or end of the new password.');
    expect(document.activeElement).toBe(fields()[1]);
    expect(change).not.toHaveBeenCalled();
  });

  it('submits at most once and clears all fields before presenting verified success', async () => {
    let complete!: (success: boolean) => void;
    change.mockImplementationOnce(()=>new Promise(resolve=>{ complete=resolve; }));
    await click('Change password');
    await fillAll();
    await act(async () => { submit(); submit(); });
    expect(change).toHaveBeenCalledExactlyOnceWith(password,next);
    expect(fields().every(f=>f.readOnly)).toBe(true);
    expect(button('Updating password…').disabled).toBe(true);
    expect(host.textContent).not.toContain('Password changed.');
    await act(async () => complete(true));
    expect(fields().map(field=>field.value)).toEqual(['','','']);
    expect(host.textContent).toContain('Password changed. Sign in with your new password.');
  });

  it('localizes a rejected current password and clears every value without claiming success', async () => {
    change.mockRejectedValueOnce(new ApiError(403,'Current password was not accepted.'));
    await act(async () => setLang('ar'));
    await click('تغيير كلمة المرور');
    await fillAll();
    await click('تحديث كلمة المرور');
    expect(document.documentElement.dir).toBe('rtl');
    expect(fields().map(field=>field.value)).toEqual(['','','']);
    expect(host.querySelector('[role=alert]')?.textContent).toBe('لم تُقبل كلمة المرور الحالية.');
    expect(document.activeElement).toBe(fields()[0]);
    expect(host.textContent).not.toContain('Current password was not accepted.');
    expect(host.textContent).not.toContain('تم تغيير كلمة المرور.');
  });
});
