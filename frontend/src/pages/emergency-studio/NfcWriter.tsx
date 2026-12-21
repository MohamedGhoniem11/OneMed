import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LockKeyhole } from 'lucide-react';
import { ConfirmDialog } from '../../components/ui';
import { nfcWriterConstructor, tagMessage } from './nfc-device';

export { canWriteNfc } from './nfc-device';

type Action = 'write' | 'rewrite' | 'lock';

const words = {
  en: {
    title: 'Write to an NFC tag', fallback: 'NFC writing needs a supported phone and browser over HTTPS. Use the QR code or link instead.',
    noUrl: 'Prepare a new NFC link in this studio to write a tag.',
    steps: 'Turn on NFC. Start the write, then bring one blank compatible tag near the phone. Verify the tag opens the correct page before you lock it.',
    write: 'Write to a blank tag', rewrite: 'Replace an existing tag', rewriteAsk: 'Replace all existing contents on the tag you tap?',
    replace: 'Replace tag contents', waiting: 'Hold the intended tag near the phone.',
    written: 'URL written. Tap the tag with your phone and verify the emergency page opens.',
    verify: 'I tapped this tag and verified the page opens.',
    lock: 'Make tag permanently read-only', lockAsk: 'This cannot be undone. A locked tag cannot be rewritten after a link changes. Keep only the tag you verified near the phone.',
    lockConfirm: 'Lock tag permanently', locked: 'The tag is now permanently read-only. Replace it if you need a different URL.',
    failed: 'The phone could not confirm the NFC operation. Check the tag before retrying; the QR fallback still works.',
    unsupportedLock: 'This browser cannot make a tag read-only.',
  },
  ar: {
    title: 'الكتابة على بطاقة NFC', fallback: 'تتطلب الكتابة هاتفًا ومتصفحًا يدعمان NFC واتصال HTTPS. استخدم رمز QR أو الرابط بدلًا من ذلك.',
    noUrl: 'جهّز رابط NFC جديدًا قبل الكتابة على البطاقة.',
    steps: 'شغّل NFC ثم ابدأ الكتابة وقرّب بطاقة فارغة واحدة من الهاتف. تأكد أن البطاقة تفتح الصفحة الصحيحة قبل قفلها.',
    write: 'الكتابة على بطاقة فارغة', rewrite: 'استبدال محتوى بطاقة موجودة', rewriteAsk: 'هل تريد استبدال كل المحتوى الموجود على البطاقة التي ستلمسها؟',
    replace: 'استبدال محتوى البطاقة', waiting: 'قرّب البطاقة المقصودة من الهاتف.',
    written: 'كُتب الرابط. المس البطاقة بهاتفك وتأكد من فتح صفحة الطوارئ.',
    verify: 'لمست هذه البطاقة وتأكدت من فتح الصفحة.',
    lock: 'جعل البطاقة للقراءة فقط نهائيًا', lockAsk: 'لا يمكن التراجع. لا يمكن إعادة الكتابة بعد تغيير الرابط. قرّب من الهاتف فقط البطاقة التي تحققت منها.',
    lockConfirm: 'قفل البطاقة نهائيًا', locked: 'البطاقة الآن للقراءة فقط نهائيًا. استبدلها إذا احتجت إلى رابط آخر.',
    failed: 'لم يتمكن الهاتف من تأكيد عملية NFC. افحص البطاقة قبل المحاولة مجددًا، أو استخدم رمز QR.',
    unsupportedLock: 'هذا المتصفح لا يدعم جعل البطاقة للقراءة فقط.',
  },
};

export function NfcWriter({ url, disabled = false }: { url: string | null; disabled?: boolean }) {
  return <Writer key={url || 'no-link'} url={url} disabled={disabled} />;
}

function Writer({ url, disabled }: {url:string|null; disabled:boolean}) {
  const { i18n } = useTranslation();
  const w = words[i18n.language.startsWith('ar') ? 'ar' : 'en'];
  const [busy, setBusy] = useState<Action>();
  const [confirm, setConfirm] = useState<'rewrite'|'lock'>();
  const [notice, setNotice] = useState<'written'|'locked'|'failed'>();
  const [verified, setVerified] = useState(false);
  const [written, setWritten] = useState(false);
  const [locked, setLocked] = useState(false);
  const current = useRef<AbortController>();
  const alive = useRef(false);
  const Reader = nfcWriterConstructor();
  const message = Reader && url ? tagMessage(url, window.location.origin) : null;
  const canLock = typeof Reader?.prototype.makeReadOnly === 'function';

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; current.current?.abort(); };
  }, []);

  async function operate(action: Action) {
    if (!Reader || !message || disabled || current.current || (action === 'lock' && (!verified || !canLock || locked))) return;
    const abort = new AbortController();
    current.current = abort;
    setBusy(action);
    setNotice(undefined);
    setConfirm(undefined);
    if (action !== 'lock') { setVerified(false); setWritten(false); setLocked(false); }
    const timeout = window.setTimeout(() => abort.abort(), 25000);
    try {
      // Do not await permission or another request before the browser gesture.
      const device = new Reader();
      if (action === 'lock') await device.makeReadOnly!({ signal: abort.signal });
      else await device.write(message, { overwrite: action === 'rewrite', signal: abort.signal });
      if (!alive.current || abort.signal.aborted) return;
      if (action === 'lock') { setLocked(true); setNotice('locked'); }
      else { setWritten(true); setNotice('written'); }
    } catch {
      if (alive.current) { setNotice('failed'); if(action === 'lock') setVerified(false); }
    } finally {
      window.clearTimeout(timeout);
      if (current.current === abort) current.current = undefined;
      if (alive.current) setBusy(undefined);
    }
  }

  return <div className="emergency-nfc-writer">
    {!Reader ? <p>{w.fallback}</p> : !message ? <p>{w.noUrl}</p> : <>
      <p>{w.steps}</p>
      <div className="emergency-studio-actions">
        <button type="button" className="btn primary" disabled={disabled||Boolean(busy)} onClick={()=>void operate('write')}>{w.write}</button>
        <button type="button" className="btn outline" disabled={disabled||Boolean(busy)} onClick={()=>setConfirm('rewrite')}>{w.rewrite}</button>
      </div>
      {busy && <p role="status">{w.waiting}</p>}
      {notice && <p role="status">{w[notice]}</p>}
      {written && canLock && !locked && <div className="emergency-studio-actions">
        <label><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> {w.verify}</label>
        <button type="button" className="btn danger" disabled={!verified||disabled||Boolean(busy)} onClick={()=>setConfirm('lock')}>
          <LockKeyhole size={16} aria-hidden="true"/> {w.lock}
        </button>
      </div>}
      {written && !canLock && <p>{w.unsupportedLock}</p>}
      {!!confirm && <ConfirmDialog title={confirm==='lock'?w.lock:w.rewrite} variant="danger"
        message={confirm==='lock'?w.lockAsk:w.rewriteAsk}
        confirmLabel={confirm==='lock'?w.lockConfirm:w.replace}
        onClose={()=>setConfirm(undefined)} onConfirm={()=>void operate(confirm)}/>}
    </>}
  </div>;
}
