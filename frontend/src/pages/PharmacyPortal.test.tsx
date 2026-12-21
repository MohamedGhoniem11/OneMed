import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FulfillmentOrder, PharmacyProfile as Profile, Thread } from '../types';
import { setLang } from '../i18n';
import { PharmacyPortal } from './PharmacyInbox';
import { PharmacyProfile } from './PharmacyProfile';

const api = vi.hoisted(() => ({
  ApiError: class extends Error { constructor(public status: number) { super('Fixture server error'); } },
  listPharmacyOrders: vi.fn(), advancePharmacyOrder: vi.fn(), cancelPharmacyOrder: vi.fn(),
  inbox: vi.fn(), getPharmacyProfile: vi.fn(), savePharmacyProfile: vi.fn(),
}));
vi.mock('../api/client', () => api);

const context: FulfillmentOrder = {
  id: 'example-order', status: 'confirmed', orderStatus: 'received', assignmentId: 'fixture-assignment',
  conversationId: 'fixture-thread', date: '2026-12-20T10:00:00Z', updatedAt: null, pharmacy: null,
  items: [{ name: 'دواء Fixture A', dose: '5 mg', dosage: '5 mg', duration: 'fixture', frequency: 'fixture', instructions: '' }],
  canChangePharmacy: false, canAdvance: true, canCancel: true, cancellationReason: null,
};
const liveThread: Thread = {
  role: 'pharmacy', id: 'fixture-thread', assignmentId: 'fixture-assignment', orderId: 'example-order',
  otherName: 'Generic viewer label', pharmacyId: 'fixture-pharmacy', orderStatus: 'received', medicines: [],
  unread: 2, updatedAt: '2026-12-20T10:05:00Z', writable: true, lastMessage: 'Do not render summary contents here',
};
const closed: FulfillmentOrder = {
  ...context, id: 'second-order', assignmentId: 'other-assignment', conversationId: 'other-thread',
  orderStatus: 'completed', canAdvance: false, canCancel: false,
  items: [{ ...context.items[0], name: 'Fixture B' }],
};
const profile: Profile = {
  id: 'fixture-pharmacy', name: 'صيدلية Fixture', address: 'Test address', city: 'Cairo', phone: '01012345678',
  hours: '', location: null, open: null,
};

describe('Plan 06 pharmacy staff UI', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await act(async () => setLang('en'));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    api.listPharmacyOrders.mockResolvedValue({ orders: [context], nextCursor: null });
    api.inbox.mockResolvedValue({ conversations: [liveThread], nextCursor: null });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    await act(async () => setLang('en'));
    vi.unstubAllGlobals();
  });
  const render = async (view: ReactNode) => {
    await act(async () => root.render(<MemoryRouter>{view}</MemoryRouter>));
  };
  const button = (label: string) => {
    const found = [...host.querySelectorAll('button')].find(b => b.textContent?.trim().startsWith(label));
    expect(found, label).toBeDefined();
    return found!;
  };
  const click = async (label: string) => { await act(async () => button(label).click()); };
  const enter = async (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!;
    await act(async () => { setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
  };
  const cards = () => [...host.querySelectorAll('[data-testid="pharmacy-order"]')];
  const inputByLabel = (label: string) => {
    const tag = [...host.querySelectorAll('label')].find(element => element.textContent === label);
    expect(tag, label).toBeDefined();
    return document.getElementById(tag!.htmlFor) as HTMLInputElement;
  };

  it('loads cursor pages and counts only matched current assignments without putting clinical content in links', async () => {
    api.listPharmacyOrders
      .mockResolvedValueOnce({ orders: [context], nextCursor: 'opaque-order-cursor' })
      .mockResolvedValueOnce({ orders: [closed], nextCursor: null });
    api.inbox.mockResolvedValue({ conversations: [
      liveThread, { ...liveThread, id: 'other-thread', assignmentId: 'superseded-assignment', unread: 10 },
    ], nextCursor: null });
    await render(<PharmacyPortal/>);
    expect(cards()).toHaveLength(1);
    expect(cards()[0].querySelector('a')?.getAttribute('href')).toBe('/app/pharmacy/messages?conversation=fixture-thread');
    expect(cards()[0].textContent).not.toContain(liveThread.lastMessage);
    expect(cards()[0].textContent).not.toContain(liveThread.otherName);
    await click('Load more orders');
    expect(api.listPharmacyOrders).toHaveBeenLastCalledWith({ limit: 20, startAfter: 'opaque-order-cursor' });
    expect(cards()).toHaveLength(2);
    expect(cards()[1].textContent).not.toContain('Unread:');
    await click('Unread');
    expect(cards()).toHaveLength(1);
    await click('Closed');
    expect(cards()[0].textContent).toContain('Fixture B');
    await click('All');
    await enter(inputByLabel('Search medicines'), 'دواء fixture');
    expect(cards()).toHaveLength(1);
    expect(cards()[0].querySelector('strong')?.getAttribute('dir')).toBe('auto');
  });

  it('keeps authorized pharmacy orders and chat usable when only the unread request fails', async () => {
    api.inbox.mockRejectedValueOnce(new api.ApiError(503));
    await render(<PharmacyPortal/>);
    expect(cards()).toHaveLength(1);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not load unread chat counts');
    expect(cards()[0].querySelector('a')?.getAttribute('href')).toContain('fixture-thread');
    await click('Retry');
    expect(cards()[0].textContent).toContain('Unread:');
    expect(api.listPharmacyOrders).toHaveBeenCalledTimes(1);
  });

  it('advances using the exact assignment and status, and refreshes without retrying a conflicting write', async () => {
    api.advancePharmacyOrder.mockRejectedValueOnce(new api.ApiError(409));
    api.listPharmacyOrders.mockResolvedValueOnce({ orders: [context], nextCursor: null })
      .mockResolvedValue({ orders: [], nextCursor: null });
    await render(<PharmacyPortal/>);
    await click('Advance');
    expect(api.advancePharmacyOrder).not.toHaveBeenCalled();
    await click('Confirm advance');
    expect(api.advancePharmacyOrder).toHaveBeenCalledExactlyOnceWith(context.id, {
      assignmentId: context.assignmentId, expectedStatus: 'received',
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('order changed');
    expect(cards()).toHaveLength(0);
  });

  it('requires a bounded cancellation reason and retains authorized terminal chat without further actions', async () => {
    const cancelled = { ...context, canAdvance: false, canCancel: false, orderStatus: 'cancelled', cancellationReason: 'Fixture reason' };
    api.cancelPharmacyOrder.mockResolvedValue(cancelled);
    api.listPharmacyOrders.mockResolvedValueOnce({ orders: [context], nextCursor: null })
      .mockResolvedValue({ orders: [cancelled], nextCursor: null });
    await render(<PharmacyPortal/>);
    await click('Cancel order');
    expect(button('Confirm cancellation').disabled).toBe(true);
    await enter(host.querySelector('textarea')!, '  Fixture reason  ');
    expect(button('Confirm cancellation').disabled).toBe(false);
    await click('Confirm cancellation');
    expect(api.cancelPharmacyOrder).toHaveBeenCalledExactlyOnceWith(context.id, {
      assignmentId: context.assignmentId, expectedStatus: 'received', reason: 'Fixture reason',
    });
    expect(cards()[0].querySelector('button')).toBeNull();
    expect(cards()[0].querySelector('a')?.getAttribute('href')).toContain('fixture-thread');
    expect(cards()[0].textContent).toContain('Fixture reason');
  });

  it('localizes the assigned order and medicine search without replacing mixed-language medicine names', async () => {
    await act(async () => setLang('ar'));
    await render(<PharmacyPortal/>);
    expect(document.documentElement.dir).toBe('rtl');
    expect(inputByLabel('ابحث عن دواء').type).toBe('search');
    expect(cards()[0].textContent).toContain('طلب روشتة');
    expect(cards()[0].textContent).toContain('دواء Fixture A');
  });

  it('removes an obsolete business phone and coordinates without changing any other field', async () => {
    api.getPharmacyProfile.mockResolvedValue({ ...profile, location: { lat: 30, lng: 31 } });
    api.savePharmacyProfile.mockResolvedValue({ ...profile, phone: '', location: null });
    await render(<PharmacyProfile/>);
    const phone = inputByLabel('Phone Number');
    expect(phone.required).toBe(false);
    await enter(phone, '');
    await enter(inputByLabel('Latitude'), '');
    await click('Save changes');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('together');
    expect(api.savePharmacyProfile).not.toHaveBeenCalled();
    await enter(inputByLabel('Longitude'), '');
    await click('Save changes');
    expect(api.savePharmacyProfile).toHaveBeenCalledExactlyOnceWith({ phone: '', location: null });
    expect(button('Save changes').disabled).toBe(true);
    expect(inputByLabel('Latitude').value).toBe('');
    expect(inputByLabel('Longitude').value).toBe('');
  });

  it('retries own-profile loading, keeps the approved name read-only and saves only changed hours', async () => {
    api.getPharmacyProfile.mockRejectedValueOnce(new api.ApiError(503)).mockResolvedValue(profile);
    api.savePharmacyProfile.mockRejectedValueOnce(new api.ApiError(409))
      .mockResolvedValueOnce({ ...profile, hours: '24/7', open: true });
    await render(<PharmacyProfile/>);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not load your pharmacy profile');
    await click('Retry');
    expect(inputByLabel('Name').readOnly).toBe(true);
    expect(host.textContent).not.toMatch(/\bratings?\b|whatsapp/i);
    expect(host.textContent).toContain('Hours unknown');
    await enter(inputByLabel('Operating hours'), '24/7');
    await click('Save changes');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('requires verification');
    expect(inputByLabel('Operating hours').value).toBe('24/7');
    await click('Save changes');
    expect(api.savePharmacyProfile.mock.calls).toEqual([[{ hours: '24/7' }], [{ hours: '24/7' }]]);
    expect(host.textContent).toContain('Open now');
    expect(button('Save changes').disabled).toBe(true);
  });
});
