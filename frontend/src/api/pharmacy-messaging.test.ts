import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FulfillmentOrder, Session } from '../types';

const session: Session = {
  token: 'test-access', expiresAt: '2035-01-01T00:00:00.000Z',
  user: { uid: 'test-user', role: 'patient', name: 'Fixture', email: 'fixture@example.com', phone: '' },
};
const unassigned: FulfillmentOrder = {
  id: 'rx-fixture', status: 'confirmed', orderStatus: null, assignmentId: null, conversationId: null,
  pharmacy: null, date: null, updatedAt: null, items: [], cancellationReason: null,
  canChangePharmacy: false, canAdvance: false, canCancel: false,
};
const assigned: FulfillmentOrder = {
  ...unassigned, orderStatus: 'received', assignmentId: 'assignment-fixture',
  conversationId: 'chat-fixture', pharmacy: { id: 'shop-fixture', name: 'Fixture shop' }, canChangePharmacy: true,
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value),
  { status, headers: { 'Content-Type': 'application/json' } });

describe('Plan 06 authenticated pharmacy and messaging transport', () => {
  const mockFetch = vi.fn<typeof fetch>();
  let api: typeof import('./client');
  beforeEach(async () => {
    vi.resetModules();
    mockFetch.mockReset();
    localStorage.clear();
    vi.stubEnv('VITE_API_MODE', 'api');
    vi.stubEnv('VITE_API_URL', '/api');
    vi.stubGlobal('fetch', mockFetch);
    api = await import('./client');
    api.saveSession(session);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  const paths = () => mockFetch.mock.calls.map(([path]) => path);
  const body = (index: number) => JSON.parse(String(mockFetch.mock.calls[index]?.[1]?.body));

  it('browses with an optional city, sending a complete opted-in location only in headers', async () => {
    const pharmacies = [{ ...assigned.pharmacy, city: 'Fixture City', hours: '', open: null }];
    mockFetch.mockResolvedValueOnce(json({ pharmacies })).mockResolvedValueOnce(json({ pharmacies }));
    await expect(api.pharmacyDirectory({ city: ' Fixture City ' })).resolves.toEqual(pharmacies);
    await api.pharmacyDirectory({ location: { lat: 0, lng: 17.125 } });
    expect(paths()).toEqual(['/api/fulfillment/pharmacies?city=Fixture+City', '/api/fulfillment/pharmacies']);
    const [first, second] = mockFetch.mock.calls.map(([, init]) => new Headers(init?.headers));
    expect(first.has('X-OneMed-Latitude')).toBe(false);
    expect(first.has('X-OneMed-Longitude')).toBe(false);
    expect(second.get('X-OneMed-Latitude')).toBe('0');
    expect(second.get('X-OneMed-Longitude')).toBe('17.125');
    expect(second.get('Authorization')).toBe('Bearer test-access');
    expect(localStorage.getItem('onemed.session')).toBe(JSON.stringify(session));
  });

  it('reads the owner order, chooses by prescription, and switches only with the current checkpoint', async () => {
    const switched = { ...assigned, conversationId: 'fresh-chat', assignmentId: 'fresh-assignment' };
    mockFetch.mockResolvedValueOnce(json({ order: unassigned }))
      .mockResolvedValueOnce(json({ order: assigned }, 201)).mockResolvedValueOnce(json({ order: switched }));
    await expect(api.getFulfillmentOrder('rx-fixture')).resolves.toEqual(unassigned);
    await expect(api.choosePharmacy('rx-fixture', 'shop-fixture')).resolves.toEqual(assigned);
    await expect(api.switchPharmacy('rx-fixture', 'second-shop', assigned.assignmentId!)).resolves.toEqual(switched);
    expect(paths()).toEqual([
      '/api/fulfillment/order/rx-fixture', '/api/fulfillment/order/rx-fixture/pharmacy', '/api/fulfillment/order/rx-fixture/pharmacy',
    ]);
    expect(mockFetch.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET', 'POST', 'PATCH']);
    expect(body(1)).toEqual({ pharmacyId: 'shop-fixture' });
    expect(body(2)).toEqual({ pharmacyId: 'second-shop', expectedAssignmentId: 'assignment-fixture' });
  });

  it('saves or clears a preference independently of pharmacy assignment', async () => {
    mockFetch.mockResolvedValueOnce(json({ pharmacyId: 'shop-fixture' })).mockResolvedValueOnce(json({ pharmacyId: null }));
    await expect(api.preferredPharmacy()).resolves.toEqual({ pharmacyId: 'shop-fixture' });
    await expect(api.setPreferredPharmacy(null)).resolves.toEqual({ pharmacyId: null });
    expect(paths()).toEqual(['/api/fulfillment/preferred/current', '/api/fulfillment/preferred/current']);
    expect(body(1)).toEqual({ pharmacyId: null });
  });

  it('uses the current pharmacy order cursor, assignment and expected status; a conflict is surfaced, not replayed', async () => {
    const page = { orders: [assigned], nextCursor: 'opaque-assignment-page' };
    const prepared = { ...assigned, orderStatus: 'verifying' };
    const checkpoint = { assignmentId: 'assignment-fixture', expectedStatus: 'received' as const };
    mockFetch.mockResolvedValueOnce(json(page)).mockResolvedValueOnce(json({ order: prepared }))
      .mockResolvedValueOnce(json({ message: 'Order has changed' }, 409));
    await expect(api.listPharmacyOrders({ status: 'received', limit: 20, startAfter: 'opaque-assignment-page' })).resolves.toEqual(page);
    await expect(api.advancePharmacyOrder('rx-fixture', checkpoint)).resolves.toEqual(prepared);
    await expect(api.cancelPharmacyOrder('rx-fixture', { ...checkpoint, reason: 'Fixture reason' }))
      .rejects.toMatchObject({ status: 409, message: 'Order has changed' });
    expect(paths()).toEqual([
      '/api/pharmacy/orders?status=received&limit=20&startAfter=opaque-assignment-page',
      '/api/pharmacy/orders/rx-fixture/status', '/api/pharmacy/orders/rx-fixture/cancel',
    ]);
    expect(body(1)).toEqual(checkpoint);
    expect(body(2)).toEqual({ ...checkpoint, reason: 'Fixture reason' });
  });

  it('looks up named recipients only under a current exact prescription scope', async () => {
    mockFetch.mockResolvedValueOnce(json({ consents: [
      { patientId: 'allowed', scope: ['records', 'prescriptions'] },
      { patientId: 'records', scope: ['records'] },
      { patientId: 'unnamed', scope: ['prescriptions'] },
    ] })).mockResolvedValueOnce(json({ patients: [
      { id: 'allowed', name: 'Fixture recipient', dateOfBirth: '1980-01-01', extra: 'not projected' },
      { id: 'records', name: 'Fixture records-only recipient' }, { id: 'unnamed', name: null },
    ] }));
    await expect(api.listPrescribingRecipients()).resolves.toEqual([
      { id: 'allowed', name: 'Fixture recipient', dateOfBirth: '1980-01-01' },
    ]);
    expect(paths()).toEqual(['/api/consents/grantee', '/api/patients/search?limit=100']);
  });

  it('posts manual clinician-entered item fields and normalizes the returned published prescription', async () => {
    const item = { name: 'Fixture item', dosage: 'Fixture amount', frequency: 'Fixture schedule', duration: 'Fixture course' };
    mockFetch.mockResolvedValueOnce(json({
      id: 'new-rx', source: 'manual', status: 'confirmed', extractionStatus: 'confirmed', orderStatus: null,
      createdAt: '2030-01-01T00:00:00.000Z', items: [{ ...item, dose: item.dosage, dosage: undefined }],
    }, 201));
    await expect(api.createManualPrescription({ patientId: 'test-patient', items: [item] }))
      .resolves.toMatchObject({ source: 'manual', status: 'confirmed', medicines: [item], orderStatus: null });
    expect(paths()).toEqual(['/api/prescriptions/manual']);
    expect(body(0)).toEqual({ patientId: 'test-patient', items: [item] });
  });

  it('uses separate inbox and thread cursors and preserves the server read-only flag', async () => {
    const inbox = { conversations: [], contacts: [], nextCursor: 'inbox-next' };
    const messages = { messages: [], nextCursor: 'older', lastId: 'latest', seenThrough: 'ack', writable: false };
    mockFetch.mockResolvedValueOnce(json(inbox)).mockResolvedValueOnce(json(messages))
      .mockResolvedValueOnce(json({ ok: true })).mockResolvedValueOnce(json({ ok: true, id: 'test-chat' }));
    await expect(api.inbox({ before: 'inbox-cursor', limit: 20 })).resolves.toEqual(inbox);
    await expect(api.listMessages('test-chat', 'thread-cursor')).resolves.toEqual(messages);
    await api.markThreadRead('test-chat', messages.lastId);
    await api.hideConversation('test-chat');
    expect(paths()).toEqual([
      '/api/messages/conversations?before=inbox-cursor&limit=20', '/api/messages/conversations/test-chat/messages?before=thread-cursor',
      '/api/messages/conversations/test-chat/read', '/api/messages/conversations/test-chat/hide',
    ]);
    expect(body(2)).toEqual({ lastId: 'latest' });
  });

  it('loads and saves only the signed-in pharmacy profile, without a tenant selector', async () => {
    const profile = { id: 'shop-fixture', name: 'Fixture Shop', address: 'Fixture Address', city: 'Fixture City', hours: '', open: null, phone: '', location: null };
    const patch = { hours: '24/7' };
    mockFetch.mockResolvedValueOnce(json(profile)).mockResolvedValueOnce(json({ ...profile, ...patch, open: true }));
    await expect(api.getPharmacyProfile()).resolves.toEqual(profile);
    await expect(api.savePharmacyProfile(patch)).resolves.toMatchObject({ hours: '24/7', open: true });
    expect(paths()).toEqual(['/api/pharmacy/profile', '/api/pharmacy/profile']);
    expect(body(1)).toEqual(patch);
  });

  it('opens an order chat by current authorized order and keeps the supplied deduplication ID on a send', async () => {
    const thread = { id: 'chat-fixture', role: 'pharmacy', orderId: 'rx-fixture', writable: true };
    const sent = { id: 'new-message', senderId: session.user.uid, text: 'Fixture availability question' };
    mockFetch.mockResolvedValueOnce(json(thread, 201)).mockResolvedValueOnce(json(sent, 201));
    await expect(api.createConversation({ orderId: 'rx-fixture' })).resolves.toEqual(thread);
    await expect(api.sendMessage('chat-fixture', sent.text, 'stable-client-id')).resolves.toEqual(sent);
    expect(paths()).toEqual(['/api/messages/conversations', '/api/messages/conversations/chat-fixture/messages']);
    expect(body(0)).toEqual({ orderId: 'rx-fixture' });
    expect(body(1)).toEqual({ text: sent.text, clientId: 'stable-client-id' });
  });

  it('retains the shared refresh-once behavior for the signed-in request', async () => {
    mockFetch.mockResolvedValueOnce(json({ message: 'Session expired' }, 401))
      .mockResolvedValueOnce(json({ accessToken: 'refreshed-test-access' }))
      .mockResolvedValueOnce(json({ order: unassigned }));
    await expect(api.getFulfillmentOrder('rx-fixture')).resolves.toEqual(unassigned);
    expect(paths()).toEqual(['/api/fulfillment/order/rx-fixture', '/api/auth/refresh', '/api/fulfillment/order/rx-fixture']);
    expect(new Headers(mockFetch.mock.calls[2][1]?.headers).get('Authorization')).toBe('Bearer refreshed-test-access');
  });
});
