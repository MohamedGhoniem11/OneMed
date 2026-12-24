import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { AccountCredentialPage } from './AccountCredentialPage';
import { readAccountEntry } from './account-entry';
import { AdminReceipt, trustedAccountLink } from './shared';

const store = vi.hoisted(() => ({
  token: 'S'.repeat(43),
  complete: vi.fn(), capture: vi.fn(),
  forget: vi.fn(),
}));
vi.mock('./account-entry', async importOriginal => ({
  ...await importOriginal<typeof import('./account-entry')>(),
  getAccountEntry: () => store.token || null,
  dropAccountEntry: store.forget, captureAccountEntry: store.capture,
}));
vi.mock('../../api/client', () => ({
  ApiError: class extends Error { constructor(public status: number) { super('private'); } },
  completeAccountLink: store.complete,
}));

function change(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('one-time admin account links', () => {
  let node: HTMLElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    store.complete.mockReset().mockResolvedValue(undefined);
    store.capture.mockReset();
    store.forget.mockReset();
    store.token = 'S'.repeat(43);
    node = document.createElement('div');
    document.body.append(node);
    root = createRoot(node);
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); });

  it('consumes only the correct fragment and scrubs it before rendering', () => {
    const history = { state: { existing: true }, replaceState: vi.fn() };
    expect(readAccountEntry({ pathname: '/accept-invite', hash: '#token=' + store.token, search: '' }, history))
      .toEqual({ kind: 'invite', token: store.token });
    expect(history.replaceState).toHaveBeenCalledWith(history.state, '', '/accept-invite');
    expect(readAccountEntry({ pathname: '/reset-password', hash: '', search: '?credential=fixture' }, history))
      .toEqual({ kind: 'reset', token: null });
    expect(history.replaceState).toHaveBeenLastCalledWith(history.state, '', '/reset-password');
    expect(readAccountEntry({pathname:'/reset-pin',hash:'#token=' + store.token,search:''},history))
      .toEqual({kind:'pin',token:store.token});
    expect(history.replaceState).toHaveBeenLastCalledWith(history.state,'','/reset-pin');
  });

  it('shows a private manually shared receipt, never a navigable bearer link', async () => {
    const path = '/accept-invite#token=' + store.token;
    expect(trustedAccountLink(path, 'https://onemed.example')).toBe('https://onemed.example' + path);
    expect(trustedAccountLink('/reset-password#token=' + store.token, 'https://onemed.example', 'invite')).toBeNull();
    expect(trustedAccountLink('/accept-invite?mode=test#token=' + store.token, 'https://onemed.example')).toBeNull();
    await act(async () => root.render(<AdminReceipt receipt={{ acceptPath: path, expiresAt: '2026-12-24T10:00:00Z' }} onClose={vi.fn()} />));
    expect(node.querySelector('[role=link], a[href]')).toBeNull();
    expect(node.querySelector('input')?.value).toBe(location.origin + path);
    expect(node.textContent).toContain('Invitation ready');
    expect(node.textContent).toContain('OneMed has not sent an email');
  });

  it('requires a different personal password when the administrator supplied a temporary one', async () => {
    await act(async () => root.render(<MemoryRouter><AccountCredentialPage kind="invite" /></MemoryRouter>));
    const form = node.querySelector('form')!;
    const temporary = form.querySelector<HTMLInputElement>('[name="activation-password"]')!;
    const chosen = form.querySelector<HTMLInputElement>('[name="new-password"]')!;
    const confirmation = form.querySelector<HTMLInputElement>('[name="confirm-password"]')!;
    await act(async () => { for (const field of [temporary, chosen, confirmation]) change(field, 'Synthetic-Temporary-123'); });
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(store.complete).not.toHaveBeenCalled();
    expect(node.textContent).toContain('choose a different personal password');
    await act(async () => { for (const field of [chosen, confirmation]) change(field, 'Synthetic-Personal-321'); });
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(store.complete).toHaveBeenCalledWith('invite', store.token, 'Synthetic-Personal-321','Synthetic-Temporary-123');
    expect(store.forget).toHaveBeenCalledWith('invite');
    expect(node.querySelector('input')).toBeNull();
    expect(node.textContent).not.toContain('Synthetic-Temporary-123');
  });

  it('uses the latest receipt if a new link arrives while a previous completion is pending',async ()=>{
    let finish!:()=>void; store.complete.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
    await act(async()=>root.render(<MemoryRouter><AccountCredentialPage kind="pin"/></MemoryRouter>));
    const form=()=>node.querySelector('form')!;
    const proof=()=>form().querySelector<HTMLInputElement>('[name=ownerPassword]')!;
    await act(async()=>change(proof(),'Synthetic first'));
    await act(async()=>{form().dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
    store.capture.mockReturnValue('R'.repeat(43));
    await act(async()=>{window.dispatchEvent(new Event('hashchange'));});
    await act(async()=>finish());
    expect(proof().value).toBe(''); expect(proof().disabled).toBe(false);
    expect(node.textContent).not.toContain('Old PIN removed');
    await act(async()=>change(proof(),'Synthetic second'));
    await act(async()=>{form().dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
    expect(store.complete).toHaveBeenLastCalledWith('pin','R'.repeat(43),'Synthetic second');
    expect(node.textContent).toContain('Old PIN removed');
  });

  it('requires only the owner password to remove a PIN, never a new PIN from the admin', async () => {
    await act(async () => root.render(<MemoryRouter><AccountCredentialPage kind="pin"/></MemoryRouter>));
    const form = node.querySelector('form')!;
    const proof=form.querySelector<HTMLInputElement>('[name=ownerPassword]')!;
    expect(form.querySelectorAll('input')).toHaveLength(1);
    expect(proof.type).toBe('password');
    await act(async () => { change(proof,'SyntheticOwner!'); });
    await act(async () => { form.querySelector<HTMLButtonElement>('[aria-label="Show password"]')!.click(); });
    expect(proof.type).toBe('text');
    expect(form.querySelector('button[aria-label="Hide password"]')?.getAttribute('aria-controls')).toBe(proof.id);
    expect(store.complete).not.toHaveBeenCalled();
    await act(async () => { form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})); });
    expect(store.complete).toHaveBeenCalledExactlyOnceWith('pin',store.token,'SyntheticOwner!');
    expect(node.querySelector('input')).toBeNull();
    expect(node.textContent).toContain('Old PIN removed');
    expect(store.forget).toHaveBeenCalledWith('pin');
  });

  it('requires a matching password and discards the form and link after confirmation', async () => {
    await act(async () => root.render(<MemoryRouter><AccountCredentialPage kind="invite" /></MemoryRouter>));
    const form = node.querySelector('form')!;
    const chosen = form.querySelector<HTMLInputElement>('[name="new-password"]')!;
    const confirmation = form.querySelector<HTMLInputElement>('[name="confirm-password"]')!;
    await act(async () => {
      change(chosen, 'Synthetic-Password-1');
      change(confirmation, 'Different-Synthetic-Password');
    });
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(store.complete).not.toHaveBeenCalled();
    expect(node.textContent).toContain("The passwords don't match.");
    await act(async () => { change(confirmation, 'Synthetic-Password-1'); });
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(store.complete).toHaveBeenCalledWith('invite', store.token, 'Synthetic-Password-1');
    expect(store.forget).toHaveBeenCalledWith('invite');
    expect(node.querySelector('input')).toBeNull();
    expect(node.textContent).toContain('Password saved');
    expect(node.textContent).not.toContain(store.token);
  });
});
