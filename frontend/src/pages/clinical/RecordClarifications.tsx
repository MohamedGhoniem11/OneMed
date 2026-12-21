import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, getRecordClarifications, publishRecordClarification, type RecordClarification } from '../../api/client';
import { Field } from '../../components/ui';
import { clinicalCopy } from './clinical-source-copy';

const visibleName = (note: RecordClarification, arabic: boolean) =>
  (arabic ? note.authorNameAr : note.authorNameEn) || note.authorName;

export function RecordClarifications({ recordId, eager = false }: { recordId: string; eager?: boolean }) {
  return <RecordClarificationView key={recordId} recordId={recordId} eager={eager}/>;
}

function RecordClarificationView({ recordId, eager }: { recordId: string; eager: boolean }) {
  const { t, i18n } = useTranslation();
  const c = clinicalCopy(i18n.language);
  const arabic = i18n.language?.startsWith('ar') ?? false;
  const [open, setOpen] = useState(eager);
  const [notes, setNotes] = useState<RecordClarification[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [canAppend, setCanAppend] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error' | 'forbidden'>('idle');
  const [form, setForm] = useState('');
  const [writing, setWriting] = useState(false);
  const [failure, setFailure] = useState(false);
  const [added, setAdded] = useState(false);
  const read = useRef<AbortController | null>(null);
  const write = useRef<AbortController | null>(null);
  const operation = useRef<{ text: string; id: string } | null>(null);
  const [reload, setReload] = useState(0);
  const forbidden = (failure: unknown) => failure instanceof ApiError && [401, 403, 404].includes(failure.status);

  function load(next?: string) {
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    setStatus('loading');
    void getRecordClarifications(recordId, next, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setNotes(previous => next
        ? [...new Map([...previous, ...result.items].map(item => [item.id, item])).values()]
        : result.items);
      setCursor(result.nextCursor);
      setCanAppend(result.mayAppend);
      setStatus('ready');
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (forbidden(error)) {
        setNotes([]); setCursor(null); setCanAppend(false); setForm(''); setStatus('forbidden');
      } else {
        setStatus('error');
      }
    });
  }

  useEffect(() => {
    if (open) load();
    return () => { read.current?.abort(); write.current?.abort(); };
  }, [open, reload]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = form.trim();
    if (writing || !canAppend || status !== 'ready' || text.length < 5) return;
    try {
      if (operation.current?.text !== text) operation.current = { text, id: crypto.randomUUID() };
      const controller = new AbortController();
      write.current = controller;
      setFailure(false); setAdded(false); setWriting(true);
      const { item } = await publishRecordClarification(recordId, text, operation.current.id, controller.signal);
      if (controller.signal.aborted) return;
      setNotes(previous => [item, ...previous.filter(note => note.id !== item.id)]);
      setForm(''); setAdded(true);
      operation.current = null;
    } catch (error) {
      if (write.current?.signal.aborted) return;
      if (forbidden(error)) {
        setNotes([]); setCursor(null); setCanAppend(false); setForm(''); setStatus('forbidden');
      } else {
        setFailure(true);
      }
    } finally { if (!write.current?.signal.aborted) setWriting(false); }
  }

  const date = new Intl.DateTimeFormat(arabic ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  return <section className="record-clarifications" aria-label={c.clarifications}>
    {!open ? <button type="button" className="btn sm outline" onClick={() => setOpen(true)}>{c.clarifications}</button> : <>
      <h3>{c.clarifications}</h3>
      <p className="muted">{c.clarificationNote}</p>
      {status === 'loading' && <p role="status" aria-busy="true">{t('loading')}</p>}
      {status === 'error' && <p role="alert">{c.clarificationLoad}{' '}
        <button type="button" className="btn sm outline" onClick={() => setReload(value => value + 1)}>{t('retry')}</button></p>}
      {status === 'forbidden' && <p role="alert">{c.clarificationForbidden}</p>}
      {status === 'ready' && (notes.length ? <ol>{notes.map(note => <li key={note.id}>
        <p className="muted">
          <strong><bdi>{visibleName(note, arabic) || (note.authorRole === 'doctor' ? c.authorDoctor : c.authorLab)}</bdi></strong>
          {note.createdAt && Number.isFinite(Date.parse(note.createdAt)) && <>{' · '}<time dateTime={note.createdAt}>{date.format(new Date(note.createdAt))} UTC</time></>}
        </p>
        <p dir="auto" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{note.text}</p>
      </li>)}</ol> : <p className="muted">{c.noClarifications}</p>)}
      {status === 'ready' && cursor && <button type="button" className="btn sm outline" disabled={writing}
        onClick={() => load(cursor)}>{c.loadOlder}</button>}
      {status === 'ready' && canAppend && <form onSubmit={event => void submit(event)}>
        <Field label={c.clarificationText} hint={c.clarificationHint}>
          <textarea className="input" dir="auto" rows={3} value={form} required minLength={5} maxLength={1000} disabled={writing}
            autoComplete="off" onChange={event => { setAdded(false); setForm(event.target.value); }} />
        </Field>
        <button className="btn primary" type="submit" disabled={writing || form.trim().length < 5}>{c.clarificationPost}</button>
        {failure && <p className="alert red" role="alert">{c.clarificationSave}</p>}
        {added && <p role="status">{c.clarificationAdded}</p>}
      </form>}
    </>}
  </section>;
}
