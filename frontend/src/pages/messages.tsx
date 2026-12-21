import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { EyeOff, MessageSquare } from 'lucide-react';
import * as api from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Badge, ConfirmDialog, Empty, PageHead, useToast } from '../components/ui';
import { LoadState } from './chat/LoadState';
import { ThreadView } from './chat/ThreadView';
import { threadId } from './chat/model';
import { useRefresh } from './chat/refresh';
import './messages.css';

export { ThreadView, LoadState };
export { useConnection, useRefresh } from './chat/refresh';

type MessagingRole = 'patient' | 'doctor' | 'pharmacy';
const isMessagingRole = (role?: string): role is MessagingRole =>
  role === 'patient' || role === 'doctor' || role === 'pharmacy';
const belongs = (role: MessagingRole, context: api.Contact | api.Thread) => role === 'patient' || role === context.role;
const peerKey = (context: api.Contact | api.Thread) => context.role === 'pharmacy'
  ? context.assignmentId : context.otherUserId + ':' + context.patientId;
const loadInbox = () => api.inbox({ limit: 30 });
const searchText = (contact: api.Contact | api.Thread) => [
  contact.otherName,
  contact.role === 'pharmacy' ? contact.medicines?.join(' ') : '',
  'lastMessage' in contact ? contact.lastMessage : '',
].join(' ').toLowerCase();

function ScopedMessages({ role }: { role: MessagingRole }) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language.startsWith('ar');
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const searchId = useId();
  const [removing, setRemoving] = useState<api.Thread>();
  const [busy, setBusy] = useState(false);
  const [paging, setPaging] = useState(false);
  const [pageError, setPageError] = useState(false);
  const [older, setOlder] = useState<api.Thread[]>([]);
  const [cursor, setCursor] = useState<string | null>();
  const [opened, setOpened] = useState<api.Thread>();
  const [dismissed, setDismissed] = useState<Record<string, string>>({});
  const state = useRefresh(loadInbox, 12000);
  const [deniedThreads, setDeniedThreads] = useState(new Set<string>());
  const refreshInbox = state.refresh;
  const onDenied = useCallback((conversationId: string) => {
    setDeniedThreads(previous => previous.has(conversationId) ? previous : new Set([...previous, conversationId]));
    refreshInbox();
  }, [refreshInbox]);
  const alive = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (state.denied) { setOlder([]); setOpened(undefined); setCursor(undefined); }
  }, [state.denied]);
  const next = cursor === undefined ? state.data?.nextCursor : cursor;
  const id = threadId(params.get('conversation') ?? params.get('thread'));
  const unique = new Map<string, api.Thread>();
  if (!state.denied) {
    for (const thread of [...(state.data?.conversations || []), ...older]) {
      if (!unique.has(thread.id)) unique.set(thread.id, thread);
    }
  }
  const ordered = [...unique.values()].filter(thread =>
    belongs(role, thread) && !deniedThreads.has(thread.id) && (!dismissed[thread.id] || dismissed[thread.id] < thread.updatedAt));
  const contacts = (state.data?.contacts || []).filter(contact => belongs(role, contact) && (contact.role === "doctor" || !deniedThreads.has(contact.conversationId)));
  const selected = ordered.find(thread => thread.id === id) || (opened?.id === id && !deniedThreads.has(id) ? opened : undefined)
    || contacts.find(contact => contact.role === 'pharmacy' && contact.conversationId === id);
  const visibleThreads = ordered.filter(thread => searchText(thread).includes(query.trim().toLowerCase()));
  const current = new Set(ordered.map(peerKey));
  const invitations = contacts.filter(contact => !current.has(peerKey(contact)) && searchText(contact).includes(query.trim().toLowerCase()));
  const openId = (conversation: string) => { setParams({ conversation }); };
  const close = () => { setParams({}); setOpened(undefined); };

  const loadOlder = async () => {
    if (!next || paging || !state.online || state.denied) return;
    setPaging(true);
    setPageError(false);
    try {
      const page = await api.inbox({ before: next, limit: 30 });
      if (!alive.current) return;
      setOlder(values => [...values, ...page.conversations]);
      setCursor(page.nextCursor);
    } catch { if (alive.current) setPageError(true); }
    finally { if (alive.current) setPaging(false); }
  };

  const open = async (peer: api.Contact) => {
    if (busy || !state.online) return;
    setBusy(true);
    try {
      const contact = peer.role === 'pharmacy' ? { orderId: peer.orderId }
        : { patientId: peer.patientId, otherUserId: peer.otherUserId };
      const thread = await api.createConversation(contact);
      if (!alive.current) return;
      setOpened(thread);
      setDeniedThreads(values => { const next = new Set(values); next.delete(thread.id); return next; });
      setDismissed(values => {
        const updated = { ...values }; delete updated[thread.id]; return updated;
      });
      openId(thread.id);
      state.refresh();
    } catch { if (alive.current) toast(ar ? 'تعذر فتح المحادثة.' : 'Could not open this conversation.', true); }
    finally { if (alive.current) setBusy(false); }
  };

  const hide = async () => {
    if (!removing || busy || !state.online) return;
    const thread = removing;
    setBusy(true);
    try {
      await api.hideConversation(thread.id);
      if (!alive.current) return;
      setDismissed(values => ({ ...values, [thread.id]: thread.updatedAt }));
      if (thread.id === id) close();
      setRemoving(undefined);
      state.refresh();
    } catch { if (alive.current) toast(ar ? 'تعذر إخفاء المحادثة.' : 'Could not hide this conversation.', true); }
    finally { if (alive.current) setBusy(false); }
  };

  const label = ar ? 'إخفاء' : 'Hide';
  const thread = id ? {
    id, otherName: selected?.otherName,
    ...(selected?.role === 'pharmacy' ? {
      orderId: selected.orderId, medicines: selected.medicines, orderStatus: selected.orderStatus,
    } : {}),
  } : null;
  return <>
    <PageHead title={t('messages')}/>
    <div className={'care-inbox' + (thread ? ' has-thread' : '')} data-messaging-role={role}>
      <section className="thread-list" aria-label={t('inbox')}>
        <label className="thread-field-label" htmlFor={searchId}>{t('search')}</label>
        <input id={searchId} className="input" type="search" dir="auto" placeholder={t('search')}
          value={query} onChange={event => setQuery(event.target.value)}/>
        <LoadState {...state}/>
        {visibleThreads.map(item => <div className="thread-row" key={item.id}>
          <button type="button" className="thread-open" aria-current={id === item.id} onClick={() => openId(item.id)}>
            <strong><bdi>{item.otherName}</bdi> {item.unread > 0 && <Badge tone="blue">
              {item.unread} {ar ? 'غير مقروءة' : 'unread'}
            </Badge>}</strong>
            {item.role === 'pharmacy' && <span dir="auto">{item.medicines?.join(', ')}</span>}
            <span dir="auto">{item.lastMessage || t('typeMessage')}</span>
          </button>
          <button type="button" className="btn outline" aria-label={label + ' ' + item.otherName} onClick={() => setRemoving(item)}>
            <EyeOff size={16}/>
          </button>
        </div>)}
        {invitations.length > 0 && <h3>{ar ? 'ابدأ محادثة' : 'Start a conversation'}</h3>}
        {invitations.map(peer => <button type="button" className="thread-open" key={peerKey(peer)}
          disabled={!state.online || busy} onClick={() => void open(peer)}>
          <bdi>{peer.otherName}</bdi>{peer.role === 'pharmacy' && <span dir="auto">{peer.medicines?.join(', ')}</span>}
        </button>)}
        {state.data && !visibleThreads.length && !invitations.length && <Empty message={query
          ? (ar ? 'لا توجد نتائج' : 'No matches')
          : (ar ? 'ستظهر المحادثات بعد الموافقة على الرعاية أو إرسال طلب.' : 'Conversations appear after care access is granted or an order is placed.')}/>}
        {(next || pageError) && !state.denied && <button type="button" className="btn outline" disabled={paging || !state.online} onClick={() => void loadOlder()}>
          {pageError ? t('retry') : (ar ? 'محادثات أقدم' : 'Older conversations')}
        </button>}
      </section>
      {thread
        ? <ThreadView key={thread.id} thread={thread} close={close} refreshInbox={state.refresh} onDenied={onDenied} availability={params.get('availability') === '1'}/>
        : <div className="thread-placeholder">{role === 'pharmacy' && <MessageSquare size={26} aria-hidden="true"/>}<Empty message={ar ? 'اختر محادثة' : 'Choose a conversation'}/></div>}
    </div>
    {removing && <ConfirmDialog title={label} confirmLabel={label} busy={busy}
      onClose={() => setRemoving(undefined)} onConfirm={() => void hide()}
      message={ar ? 'هل تريد إخفاء المحادثة لك وحدك؟ ستظهر مجددًا عند وصول رسالة جديدة.'
        : 'Hide this thread for you only? New messages will bring it back.'}/>}
  </>;
}

export function Messages() {
  const { session } = useAuth();
  if (!session || !isMessagingRole(session.user.role)) return null;
  return <ScopedMessages key={session.user.uid + ':' + session.user.role} role={session.user.role}/>;
}
