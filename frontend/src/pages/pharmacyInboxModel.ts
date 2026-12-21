import type { FulfillmentOrder } from '../types';

export const ORDER_FILTERS = ['all', 'progress', 'unread', 'closed'] as const;
export type OrderFilter = typeof ORDER_FILTERS[number];
type ThreadMarker = { id: string; assignmentId: string | null; unread: number };

export function unreadForOrder(order: FulfillmentOrder, byThread: ReadonlyMap<string, ThreadMarker>): number {
  const thread = order.conversationId && byThread.get(order.conversationId);
  return thread && order.assignmentId && thread.assignmentId === order.assignmentId ? thread.unread : 0;
}

const normalizeSearch = (value: string) => value.normalize('NFKC').toLowerCase().trim();
export function filterOrders(orders: readonly FulfillmentOrder[], search: string,
  unreadFor: (order: FulfillmentOrder) => number) {
  const query = normalizeSearch(search);
  return orders.reduce<Record<OrderFilter, FulfillmentOrder[]>>((result, order) => {
    if (query && !order.items.some(item => normalizeSearch(item.name).includes(query))) return result;
    result.all.push(order);
    if (order.orderStatus === 'completed' || order.orderStatus === 'cancelled') result.closed.push(order);
    else if (order.orderStatus) result.progress.push(order);
    if (unreadFor(order) > 0) result.unread.push(order);
    return result;
  }, { all: [], progress: [], unread: [], closed: [] });
}
