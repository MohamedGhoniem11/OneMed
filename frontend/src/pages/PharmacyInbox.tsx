import { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Store } from 'lucide-react';
import * as api from '../api/client';
import type { FulfillmentOrder } from '../types';
import { Badge, Empty, PageHead, Skeleton, useToast } from '../components/ui';
import { PharmacyOrderCard, type PharmacyAction } from '../components/PharmacyOrderCard';
import { PharmacyOrderDialog } from '../components/PharmacyOrderDialog';
import { usePharmacyPages } from '../hooks/usePharmacyPages';
import { useConnection } from './chat/refresh';
import { filterOrders, ORDER_FILTERS, unreadForOrder, type OrderFilter } from './pharmacyInboxModel';
import './pharmacy-workspace.css';

const loadOrders = async (startAfter?: string) => {
  const { orders, nextCursor } = await api.listPharmacyOrders({ limit: 20, startAfter });
  return { rows: orders, nextCursor };
};
const loadThreads = async (before?: string) => {
  const { conversations, nextCursor } = await api.inbox({ limit: 50, before });
  return {
    rows: conversations.flatMap(thread => thread.role === 'pharmacy'
      ? [{ id: thread.id, assignmentId: thread.assignmentId, unread: thread.unread }]
      : []),
    nextCursor,
  };
};

export function PharmacyPortal() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const online = useConnection();
  const orders = usePharmacyPages(loadOrders);
  const threads = usePharmacyPages(loadThreads);
  const [filter, setFilter] = useState<OrderFilter>('all');
  const [search, setSearch] = useState('');
  const searchId = useId();
  const [pending, setPending] = useState<{ order: FulfillmentOrder; action: PharmacyAction } | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const writing = useRef(false);
  const byThread = new Map((threads.failure ? [] : threads.rows ?? []).map(thread => [thread.id, thread]));
  const unread = (order: FulfillmentOrder) => unreadForOrder(order, byThread);
  const groups = filterOrders(orders.rows ?? [], search, unread);
  const visible = groups[filter];
  const num = new Intl.NumberFormat(i18n.language);
  const unreadKnown = Boolean(threads.rows && !threads.failure);
  const unreadIncomplete = unreadKnown && Boolean(threads.cursor);
  const refresh = () => { orders.refresh(); threads.refresh(); };
  const mutate = async (reason?: string) => {
    const order = pending?.order;
    if (writing.current || !online || !pending || !order?.assignmentId || !order.orderStatus) return;
    if (pending.action === 'cancel' && (!order.canCancel || !reason)) return;
    if (pending.action === 'advance' && !order.canAdvance) return;
    const checkpoint = { assignmentId: order.assignmentId, expectedStatus: order.orderStatus };
    writing.current = true;
    setBusy(true);
    setActionError('');
    try {
      const updated = pending.action === 'cancel' && reason
        ? await api.cancelPharmacyOrder(order.id, { ...checkpoint, reason })
        : await api.advancePharmacyOrder(order.id, checkpoint);
      orders.invalidate(order.id, updated);
      threads.refresh();
      toast(t('saved'));
    } catch (error) {
      const stale = error instanceof api.ApiError && [401, 403, 404, 409].includes(error.status);
      // A stale/missing assignment or uncertain request is not retried as a write.
      orders.invalidate(order.id);
      threads.refresh();
      setActionError(t(stale ? 'pharmacyStaff.orderChanged' : 'pharmacyStaff.orderUpdateFailed'));
    } finally {
      setPending(null);
      setBusy(false);
      writing.current = false;
    }
  };

  return <div className="pharmacy-workspace pharmacy-inbox">
    <PageHead title={t('inbox')} subtitle={t('pharmacyStaff.subtitle')} actions={
      <Link className="btn outline" to="/app/pharmacy/profile"><Store size={16} aria-hidden="true"/>
        {t('pharmacyStaff.profileLink')}</Link>
    }/>
    {!online && <p className="alert amber" role="status">{t('pharmacyStaff.offline')}</p>}
    {actionError && <p role="alert" className="alert red">{actionError}</p>}
    <div className="pharmacy-inbox-tools">
      <div className="pharmacy-inbox-controls pharmacy-inbox-search">
        <label htmlFor={searchId}>{t('pharmacyStaff.search')}</label>
        <input id={searchId} type="search" className="input" dir="auto"
          placeholder={t('pharmacyStaff.search')} value={search} onChange={event => setSearch(event.target.value)}/>
        <button type="button" className="btn outline" onClick={refresh} disabled={!online || orders.pending}>
          <RefreshCw size={16} aria-hidden="true"/>{t('refresh')}</button>
      </div>
      <div className="pharmacy-inbox-controls pharmacy-inbox-filters" role="group" aria-label={t('pharmacyStaff.filters')}>
        {ORDER_FILTERS.map(key => <button type="button" key={key} className="btn outline"
          aria-pressed={filter === key} onClick={() => setFilter(key)}>
          {t(key === 'all' ? 'all' : 'pharmacyStaff.' + key)}
          <Badge tone="gray"><bdi>{!orders.rows || (key === 'unread' && !unreadKnown) ? '–' : num.format(groups[key].length)}</bdi></Badge>
        </button>)}
      </div>
      {orders.rows && <p className="hint" role="status">{t('pharmacyStaff.loadedCounts')}{' '}
        {unreadIncomplete && t('pharmacyStaff.partialUnread')}</p>}
    </div>

    {orders.failure && <div className="alert red" role="alert">{t('pharmacyStaff.ordersError')}{' '}
      <button type="button" className="btn outline" disabled={!online || orders.pending} onClick={orders.retry}>{t('retry')}</button>
    </div>}
    {threads.failure && <div className="alert amber" role="alert">{t('pharmacyStaff.unreadError')}{' '}
      <button type="button" className="btn outline" disabled={!online || threads.pending} onClick={threads.retry}>{t('retry')}</button>
    </div>}
    {!orders.rows && !orders.failure && online && <div role="status" aria-busy="true">
      <span className="sr-only">{t('loading')}</span><Skeleton lines={3}/>
    </div>}
    <section className="grid" aria-label={t('inbox')}>
      {visible.map(order => <PharmacyOrderCard key={order.id} order={order} unread={unread(order)} busy={busy || !online}
        onAction={action => { setActionError(''); setPending({ order, action }); }}/>)}
      {orders.rows && visible.length === 0 && <Empty message={t(filter === 'unread' && !unreadKnown
        ? 'pharmacyStaff.unreadPending' : groups.all.length === 0 && !search && !orders.cursor
          ? 'pharmacyStaff.empty' : 'pharmacyStaff.noMatches')}/>}
    </section>
    <div className="form-actions">
      {orders.cursor && <button type="button" className="btn outline" onClick={orders.more} disabled={!online || orders.pending}>
        {t(orders.pending ? 'loading' : 'pharmacyStaff.moreOrders')}</button>}
      {threads.cursor && <button type="button" className="btn outline" onClick={threads.more} disabled={!online || threads.pending}>
        {t(threads.pending ? 'loading' : 'pharmacyStaff.moreUnread')}</button>}
    </div>
    {pending && <PharmacyOrderDialog action={pending.action} busy={busy} online={online} onConfirm={reason => void mutate(reason)}
      onClose={() => { if (!writing.current) setPending(null); }}/>}
  </div>;
}
