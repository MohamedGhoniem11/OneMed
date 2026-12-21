import { Link } from 'react-router-dom';
import { MessageCircle, PackageCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { FulfillmentOrder } from '../types';
import { Badge, StatusBadge } from './ui';
import { MedicineRows, OrderProgress } from './PrescriptionDetails';

export type PharmacyAction = 'advance' | 'cancel';
export function PharmacyOrderCard({ order, unread, busy, onAction }: {
  order: FulfillmentOrder;
  unread: number;
  busy: boolean;
  onAction: (action: PharmacyAction) => void;
}) {
  const { t, i18n } = useTranslation();
  const day = order.date && new Date(order.date);
  const date = day && Number.isFinite(day.getTime())
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'Africa/Cairo' }).format(day)
    : null;
  const canAct = Boolean(order.assignmentId && order.orderStatus);
  const chat = order.assignmentId && order.conversationId
    ? '/app/pharmacy/messages?' + new URLSearchParams({ conversation: order.conversationId }).toString()
    : null;
  return <article className="card pharmacy-order-card" data-testid="pharmacy-order">
    <header className="pharmacy-order-head">
      <div>
        <h2>{t('pharmacyStaff.order')}</h2>
        {date && <time dateTime={order.date ?? undefined}>{date}</time>}
      </div>
      <StatusBadge status={order.orderStatus}/>
    </header>
    <MedicineRows items={order.items}/>
    <OrderProgress status={order.orderStatus}/>
    {order.orderStatus === 'cancelled' && order.cancellationReason &&
      <p className="alert amber">{t('pharmacyStaff.cancellationReason')}: <bdi>{order.cancellationReason}</bdi></p>}
    <div className="pharmacy-order-actions">
      {canAct && order.canAdvance && <button type="button" className="btn primary" disabled={busy}
        onClick={() => onAction('advance')}><PackageCheck size={16} aria-hidden="true"/>{t('advance')}</button>}
      {chat && <Link className="btn outline" to={chat}><MessageCircle size={16} aria-hidden="true"/>
        {t('pharmacyStaff.orderChat')}
        {unread > 0 && <Badge tone="blue"><span className="sr-only">{t('pharmacyStaff.unread')}: </span>
          <bdi>{new Intl.NumberFormat(i18n.language).format(unread)}</bdi></Badge>}
      </Link>}
      {canAct && order.canCancel && <button type="button" className="btn danger" disabled={busy}
        onClick={() => onAction('cancel')}>{t('pharmacyStaff.cancelOrder')}</button>}
    </div>
  </article>;
}
