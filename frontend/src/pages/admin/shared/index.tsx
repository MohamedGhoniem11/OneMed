import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { useRecoveryCopy } from '../../../auth/recovery-copy';
import './admin.css';

export function AdminPage({ title, description, actions, children, sheetDialogs = false, className = '' }: {
  title: string; description?: string; actions?: ReactNode; children?: ReactNode; sheetDialogs?: boolean; className?: string;
}) {
  return <div className={['admin-page', sheetDialogs && 'admin-page--sheet-dialogs', className].filter(Boolean).join(' ')}>
    <header className="admin-page-heading">
      <div><h1>{title}</h1>{description && <p className="muted">{description}</p>}</div>
      {actions && <div className="admin-toolbar">{actions}</div>}
    </header>
    {children}
  </div>;
}

export function AdminProblem({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  return <div className="admin-problem" role="alert">
    <p>{message}</p>
    {onRetry && <button className="btn outline sm" type="button" onClick={onRetry}>{t('adminTryAgain')}</button>}
  </div>;
}

export function AdminDialog({ title, description, onClose, children, footer, preventClose = false }: {
  title: string; description?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; preventClose?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const el = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = el.current;
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    return () => {
      if (dialog?.open && typeof dialog.close === 'function') dialog.close();
      else dialog?.removeAttribute('open');
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return <dialog ref={el} className="admin-dialog" aria-modal="true" aria-labelledby={id}
    aria-describedby={description ? id + '-description' : undefined}
    onCancel={event => { event.preventDefault(); if (!preventClose) onClose(); }}>
    <header className="admin-dialog-heading">
      <h2 id={id}>{title}</h2>
      <button className="icon-btn" type="button" disabled={preventClose} onClick={onClose} aria-label={t('close')}><X size={20} /></button>
    </header>
    <div className="admin-dialog-body">
      {description && <p id={id + '-description'} className="muted">{description}</p>}
      {children}
    </div>
    {footer && <div className="admin-dialog-footer">{footer}</div>}
  </dialog>;
}

export type AccountLinkKind = 'invite' | 'reset' | 'pin';
export type AccountLinkReceipt = { acceptPath: string; expiresAt: string };

export function trustedAccountLink(path: string, origin: string, kind?: AccountLinkKind): string | null {
  const match = /^\/(accept-invite|reset-password|reset-pin)#token=[A-Za-z0-9_-]{43}$/.exec(path);
  if (!match || (kind && (match[1] === 'accept-invite' ? 'invite' : match[1] === 'reset-pin' ? 'pin' : 'reset') !== kind)) return null;
  try {
    const base = new URL(origin);
    if (!['https:', 'http:'].includes(base.protocol)) return null;
    return new URL(path, base.origin).href;
  } catch {
    return null;
  }
}

export function AdminReceipt({ receipt, onClose, kind }: {
  receipt: AccountLinkReceipt; onClose: () => void; kind?: AccountLinkKind;
}) {
  const { t, i18n } = useTranslation();
  const [copy, setCopy] = useState<'idle' | 'done' | 'manual'>('idle');
  const input = useRef<HTMLInputElement>(null);
  const path = typeof receipt.acceptPath === 'string' ? receipt.acceptPath : '';
  const c = useRecoveryCopy();
  useEffect(() => {
    window.addEventListener('pagehide',onClose);
    return () => window.removeEventListener('pagehide',onClose);
  }, [onClose]);
  const type = kind ?? (path.startsWith('/reset-password#') ? 'reset' : path.startsWith('/reset-pin#') ? 'pin' : 'invite');
  const link = trustedAccountLink(path, window.location.origin, type);
  const expires = new Date(receipt.expiresAt);
  const date = Number.isFinite(expires.getTime())
    ? new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(expires)
    : null;
  const label = type === 'pin' ? c.pinCopy : t(type === 'invite' ? 'adminCopyInvite' : 'adminCopyReset');
  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopy('done');
    } catch {
      input.current?.focus();
      input.current?.select();
      setCopy('manual');
    }
  }
  return <AdminDialog title={type === 'pin' ? c.pinReady : t(type === 'invite' ? 'adminInviteReady' : 'adminResetReady')} onClose={onClose}
      description={t('adminShareManually')}>
    {link ? <>
      {date && <p>{t('adminLinkExpiry', { date })}</p>}
      <input ref={input} className="input admin-credential-display" type="text" dir="ltr"
        aria-label={label} value={link} readOnly autoComplete="off" spellCheck={false} />
      <p className="hint" role="status" aria-live="polite">{copy === 'done' ? t('adminCopied') : copy === 'manual' ? t('adminCopyManually') : ''}</p>
    </> : <AdminProblem message={t('adminInvalidReceipt')} />}
    <div className="admin-toolbar admin-dialog-actions">
      {link && <button type="button" className="btn outline" onClick={() => { void copyLink(); }}>{label}</button>}
      <button type="button" className="btn primary" onClick={onClose}>{t('adminDone')}</button>
    </div>
  </AdminDialog>;
}
