import { Fragment, type FormEvent, useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Send } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { Empty, StatusBadge } from '../../components/ui';
import { LoadState } from './LoadState';
import { type ThreadMeta, useThreadSession } from './useThreadSession';

export function ThreadView({ thread, close, refreshInbox, onDenied, availability = false }: {
  thread: ThreadMeta; close: () => void; refreshInbox: () => void; onDenied?: (conversationId: string) => void; availability?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language.startsWith('ar');
  const { session } = useAuth();
  const draftId = useId();
  const ui = useThreadSession(thread, refreshInbox, availability && session?.user.role === 'patient', ar);
  useEffect(() => { if (ui.denied) onDenied?.(thread.id); }, [ui.denied, onDenied, thread.id]);
  const authorized = !ui.denied && ui.state.data !== undefined;
  const date = (timestamp: string) => new Date(timestamp).toLocaleDateString(i18n.language, {
    day: 'numeric', month: 'short', year: 'numeric',
  });
  const submit = (event: FormEvent) => { event.preventDefault(); void ui.send(); };

  return <section ref={ui.shell} className="thread-view" aria-label={t('messages')}>
    <header>
      <button type="button" className="btn outline thread-back" onClick={close} aria-label={t('back')}>
        <ArrowLeft size={18}/>
      </button>
      <div className="thread-heading">
        <h2 dir="auto">{authorized ? thread.otherName || t('messages') : t('messages')}</h2>
        {authorized && thread.orderId && <div className="thread-order-context">
          <StatusBadge status={thread.orderStatus}/>
          {(thread.medicines || []).map((medicine, index) =>
            <bdi className="thread-medicine" key={medicine + index}>{medicine}</bdi>)}
        </div>}
      </div>
    </header>
    <div className="thread-advice">
      {ar ? 'المحادثة ليست للطوارئ.' : 'Chat is not for emergencies.'}
      <a href="tel:123">{ar ? 'اتصل بالإسعاف ١٢٣' : 'Call 123 in Egypt'}</a>
    </div>
    {ui.denied ? <div className="thread-log" role="alert">
      <Empty message={ar ? 'المحادثة لم تعد متاحة. ارجع إلى صندوق الرسائل.' : 'Thread unavailable. Return to the inbox.'}/>
    </div> : <>
      <div ref={ui.log} className="thread-log" role="log" aria-label={t('messages')} aria-live="polite"
        onScroll={event => {
          const element = event.currentTarget;
          const near = element.scrollHeight - element.clientHeight - element.scrollTop < 48;
          if (near && !ui.bottom.current && ui.latest) ui.jump();
          ui.bottom.current = near;
        }}>
        <LoadState {...ui.state}/>
        {ui.pageError && <div className="alert red thread-inline-alert" role="alert">
          <span>{ar ? 'تعذر تحديث المحادثة.' : 'Could not update this conversation.'}</span>
          <button type="button" className="btn outline" onClick={ui.state.refresh}>{t('retry')}</button>
        </div>}
        {ui.history?.nextCursor && <button type="button" className="btn outline" disabled={ui.paging || !ui.state.online} onClick={() => void ui.older()}>
          {ar ? 'رسائل أقدم' : 'Older messages'}
        </button>}
        {authorized && ui.history?.messages.length === 0 && <Empty message={ar ? 'أرسل الرسالة الأولى.' : 'Send the first message.'}/>}
        {ui.history?.messages.map((message, index, all) => {
          const mine = message.senderId === session?.user.uid;
          const seen = Boolean(ui.state.data?.seenThrough && ui.state.data.seenThrough >= message.sentAt);
          return <Fragment key={message.id}>
            {(!index || date(all[index - 1].sentAt) !== date(message.sentAt)) && <div className="thread-date">{date(message.sentAt)}</div>}
            <div className={mine ? 'thread-bubble own' : 'thread-bubble'}>
              <div dir="auto">{message.text}</div>
              <small>
                <time dateTime={message.sentAt}>{new Date(message.sentAt).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })}</time>
                {mine && <span> · {seen ? (ar ? 'مقروءة' : 'Seen') : (ar ? 'أُرسلت' : 'Sent')}</span>}
              </small>
            </div>
          </Fragment>;
        })}
      </div>
      {(ui.latest || ui.prefillError || ui.failed) && <div className="thread-feedback">
        {ui.latest && <button type="button" className="btn outline thread-jump" onClick={ui.jump}>
          {ar ? 'اذهب إلى أحدث الرسائل' : 'Jump to latest messages'}
        </button>}
        {ui.prefillError && <div className="alert amber thread-inline-alert" role="status">
          <span>{ar ? 'تعذر تجهيز السؤال. يمكنك كتابة رسالتك أو إعادة المحاولة.' : 'Could not prepare the draft. Type your message or retry.'}</span>
          <button type="button" className="btn outline" onClick={ui.retryPrefill}>{t('retry')}</button>
        </div>}
        {ui.failed && <div className="alert red thread-inline-alert" role="alert">
          <span>{ar ? 'تعذر تأكيد إرسال رسالتك الأخيرة.' : 'Could not confirm your last message.'}</span>
          <button type="button" className="btn outline" onClick={() => void ui.send(true)} disabled={ui.sending || !ui.state.online || !ui.writable}>{t('retry')}</button>
        </div>}
      </div>}
      {authorized && !ui.writable
        ? <p className="thread-read-only" role="status">{ar ? 'هذه المحادثة للقراءة فقط.' : 'This conversation is read-only.'}</p>
        : <form className="thread-composer" onSubmit={submit}>
          <label className="thread-field-label" htmlFor={draftId}>{t('typeMessage')}</label>
          <textarea id={draftId} className="input" rows={1} dir="auto" value={ui.draft} placeholder={t('typeMessage')}
            maxLength={4000} disabled={!ui.writable} autoComplete="off" inputMode="text" enterKeyHint="send"
            onChange={event => ui.edit(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault(); void ui.send();
              }
            }}/>
          <button type="submit" className="btn primary" aria-label={t('send')} aria-busy={ui.sending}
            disabled={!ui.state.online || !ui.draft.trim() || ui.sending || !ui.writable}>
            {ui.sending ? (ar ? 'جارٍ الإرسال…' : 'Sending…') : <Send size={18}/>}
          </button>
        </form>}
    </>}
  </section>;
}
