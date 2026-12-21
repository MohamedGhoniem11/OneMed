import type { Message } from '../../types';

type History = { messages: Message[]; nextCursor?: string | null };
type OrderedMedicine = { name: string; dose?: string; dosage?: string };

export function threadId(value: string | null) {
  return value && /^[A-Za-z0-9_-]{1,160}$/.test(value) ? value : null;
}

export function mergeMessages(previous: History | undefined, page: History, appendOlder = false): History {
  if (!previous) return page;
  const items = new Map(previous.messages.map(message => [message.id, message]));
  let changed = false;
  for (const message of page.messages) {
    if (!items.has(message.id)) { items.set(message.id, message); changed = true; }
  }
  const nextCursor = appendOlder ? page.nextCursor : previous.nextCursor;
  if (!changed && nextCursor === previous.nextCursor) return previous;
  return {
    nextCursor,
    messages: [...items.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id)),
  };
}

/** A missed foreground interval may leave a gap between latest and cached pages. */
export function disjointLatest(previous: History, next: History): boolean {
  if (!previous.messages.length || !next.messages.length || !next.nextCursor) return false;
  const old = new Set(previous.messages.map(message => message.id));
  return !next.messages.some(message => old.has(message.id))
    && next.messages[0].sentAt > previous.messages[previous.messages.length - 1].sentAt;
}

export function availabilityDraft(items: OrderedMedicine[], arabic: boolean): string {
  const labels = items.map(item => [item.name, item.dosage || item.dose].filter(Boolean).join(' ').trim()).filter(Boolean);
  const greeting = arabic ? 'مرحبًا، هل هذه الأدوية متوفرة حاليًا؟' : 'Hello, are these medicines currently available?';
  return labels.length ? greeting + '\n' + labels.join('\n') : greeting;
}
