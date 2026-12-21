import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/ui';
import { setLang } from '../../i18n';
import { Messages } from '../messages';
import { availabilityDraft, disjointLatest, mergeMessages } from './model';
import { useRefresh } from './refresh';

const api = vi.hoisted(() => {
  class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) { super(message); this.status = status; }
  }
  return {
    ApiError, inbox: vi.fn(), listMessages: vi.fn(), getFulfillmentOrder: vi.fn(),
    sendMessage: vi.fn(), markThreadRead: vi.fn(), hideConversation: vi.fn(), createConversation: vi.fn(),
  };
});
vi.mock('../../api/client', () => api);
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ session: { user: { uid: 'fixture-owner', role: 'patient' } } }),
}));

const conversation = {
  role: 'pharmacy', id: 'opaque-thread', updatedAt: '2026-12-20T10:00:00Z', unread: 0, writable: true,
  assignmentId: 'opaque-assignment', orderId: 'fixture-order', otherName: 'Fixture Pharmacy',
  orderStatus: 'received', medicines: ['Fixture item'],
};
const empty = { messages: [], nextCursor: null, writable: true };

describe('unified OneMed chat', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    await act(async () => setLang('en'));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    api.inbox.mockResolvedValue({ conversations: [conversation], contacts: [], nextCursor: null });
    api.listMessages.mockResolvedValue(empty);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function render(path: string) {
    await act(async () => root.render(<MemoryRouter initialEntries={[path]}><ToastProvider><Messages/></ToastProvider></MemoryRouter>));
  }

  it('prefills only a current authenticated order and retries an edited question with the same client ID', async () => {
    api.getFulfillmentOrder.mockResolvedValue({ conversationId: 'opaque-thread', items: [{ name: 'Fixture item', dosage: 'Fixture amount' }] });
    api.sendMessage.mockRejectedValueOnce(new Error('Temporary connection loss')).mockResolvedValueOnce({
      id: 'confirmed-message', conversationId: 'opaque-thread', senderId: 'fixture-owner',
      text: 'هل هذا متوفر؟ Fixture item', sentAt: '2026-12-20T11:00:00Z',
    });
    await render('/app/patient/messages?conversation=opaque-thread&availability=1');
    const composer = host.querySelector('textarea')!;
    expect(composer.labels?.item(0)?.textContent).toBe('Type a message…');
    expect(host.querySelector<HTMLInputElement>('input[type=search]')?.labels?.item(0)?.textContent).toBe('Search');
    expect(composer.value).toContain('Fixture item Fixture amount');
    expect(api.getFulfillmentOrder).toHaveBeenCalledExactlyOnceWith('fixture-order');
    expect(api.sendMessage).not.toHaveBeenCalled();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(composer, 'هل هذا متوفر؟ Fixture item');
      composer.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      composer.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    const retry = [...host.querySelectorAll('button')].find(button => button.textContent === 'Retry')!;
    expect(retry).toBeDefined();
    await act(async () => retry.click());
    const first = api.sendMessage.mock.calls[0];
    expect(api.sendMessage.mock.calls.map(call => call.slice(0,3))).toEqual([first.slice(0,3), first.slice(0,3)]);
    expect(first.slice(0, 2)).toEqual(['opaque-thread', 'هل هذا متوفر؟ Fixture item']);
    expect(host.querySelectorAll('.thread-bubble.own')).toHaveLength(1);
    expect(host.querySelector('textarea')!.value).toBe('');
  });

  it('keeps the composer editable during a timed-out send and retries only the same prior attempt', async () => {
    vi.useFakeTimers();
    const before = 'هل يتوفر Fixture medicine';
    const next = 'New unsent draft';
    api.sendMessage.mockImplementationOnce((_thread, _text, _key, signal: AbortSignal) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted','AbortError')), { once:true })))
      .mockResolvedValueOnce({
        id:'confirmed-message', conversationId:'opaque-thread', senderId:'fixture-owner',
        text:before, sentAt:'2026-12-20T11:00:00Z',
      });
    await render('/app/patient/messages?conversation=opaque-thread');
    const composer = host.querySelector('textarea')!;
    const fill = (value: string) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(composer, value);
      composer.dispatchEvent(new Event('input', { bubbles:true }));
    };
    await act(async () => { composer.focus(); fill(before); });
    // Confirming an IME composition with Enter is not a send.
    await act(async () => composer.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter',isComposing:true,bubbles:true })));
    expect(api.sendMessage).not.toHaveBeenCalled();
    await act(async () => composer.form!.dispatchEvent(new Event('submit', { bubbles:true,cancelable:true })));
    expect(composer.disabled).toBe(false);
    expect(document.activeElement).toBe(composer);
    await act(async () => fill(next));
    await act(async () => vi.advanceTimersByTimeAsync(12_000));
    expect(api.sendMessage).toHaveBeenCalledTimes(1);
    expect(api.sendMessage.mock.calls[0][3].aborted).toBe(true);
    expect(host.textContent).toContain('Could not confirm your last message');
    expect(composer.value).toBe(next);
    const retry = [...host.querySelectorAll('button')].find(button => button.textContent === 'Retry')!;
    await act(async () => retry.click());
    expect(api.sendMessage.mock.calls.map(call => call.slice(0,3))).toEqual([
      ['opaque-thread',before,api.sendMessage.mock.calls[0][2]],
      ['opaque-thread',before,api.sendMessage.mock.calls[0][2]],
    ]);
    expect(composer.value).toBe(next);
    expect(host.querySelectorAll('.thread-bubble.own')).toHaveLength(1);
  });
  it('clears old messages, disables the composer and stops polling after reassignment denial', async () => {
    vi.useFakeTimers();
    api.inbox.mockResolvedValue({ conversations: [{ ...conversation, lastMessage: "Retired fixture thread" }], contacts: [], nextCursor: null });
    api.listMessages.mockResolvedValueOnce({
      ...empty, messages: [{ id: 'old-message', conversationId: 'opaque-thread', senderId: 'peer:',
        text: 'Retired fixture thread', sentAt: '2026-12-20T09:30:00Z' }],
    }).mockRejectedValueOnce(new api.ApiError(403, 'Gone'));
    await render('/app/patient/messages?conversation=opaque-thread');
    expect(host.querySelector('.thread-log')?.textContent).toContain('Retired fixture thread');
    await act(async () => vi.advanceTimersByTimeAsync(4200));
    expect(host.querySelector('.thread-view')?.textContent).toContain('Thread unavailable');
    expect(host.textContent).not.toContain('Retired fixture thread');
    expect(host.querySelector('textarea')).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(api.listMessages).toHaveBeenCalledTimes(2);
  });

  it('coalesces repeated foreground refreshes and stops timers on unmount', async () => {
    vi.useFakeTimers();
    let finish!: (value: string) => void;
    const load = vi.fn<() => Promise<string>>().mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve; }))
      .mockResolvedValue('latest');
    function Probe() {
      const state = useRefresh(load, 1000);
      return <button onClick={state.refresh}>{state.data || 'Refresh'}</button>;
    }
    await act(async () => root.render(<Probe/>));
    await act(async () => {
      host.querySelector('button')!.click();
      host.querySelector('button')!.click();
    });
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => finish('first'));
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => root.render(null));
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(load).toHaveBeenCalledTimes(2);
  });
});

it('keeps paged messages chronological, detects a gap and localizes availability copy', () => {
  const item = (id: string, hour: string) => ({ id, conversationId: 'opaque-thread', senderId: 'peer:',
    text: id, sentAt: '2026-12-20T' + hour + ':00:00Z' });
  const current = { messages: [item('newer', '11')], nextCursor: 'cursor' };
  const old = { messages: [item('older', '10'), item('newer', '11')], nextCursor: null };
  expect(mergeMessages(current, old, true)).toEqual(old);
  expect(mergeMessages(current, current)).toBe(current);
  expect(disjointLatest(current, { messages: [item('later', '12')], nextCursor: 'more' })).toBe(true);
  expect(availabilityDraft([{ name: 'Fixture item', dosage: 'Fixture amount' }], true))
    .toBe('مرحبًا، هل هذه الأدوية متوفرة حاليًا؟\nFixture item Fixture amount');
});
