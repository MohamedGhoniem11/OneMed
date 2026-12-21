import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Card, ConfirmDialog, PageHead, SkeletonCards } from '../../components/ui';
import { useAuth } from '../../auth/AuthContext';
import { canWriteNfc, NfcWriter } from './NfcWriter';
import { StudioHistory, StudioPrivacy, StudioShare } from './StudioPanels';
import { studioCopy } from './studioCopy';
import { useEmergencyLinks, type LinkAction } from './useEmergencyLinks';
import { useEmergencyPrivacy } from './useEmergencyPrivacy';
import { StudioDetailsEditor } from './StudioDetailsEditor';
import { PatientFirstAidPanel } from './PatientFirstAidPanel';
import './studio.css';

export function PatientEmergencyStudio() {
  const { session } = useAuth();
  return session?.user.role === 'patient' ? <Studio key={session.user.uid}/> : null;
}

function Studio() {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language || 'en';
  const copy = locale.startsWith('ar') ? studioCopy.ar : studioCopy.en;
  const [online, setOnline] = useState(() => navigator.onLine);
  const [confirm, ask] = useState<LinkAction | null>(null);
  const links = useEmergencyLinks();
  const privacy = useEmergencyPrivacy(links.initialPrivacy, online);
  const supported = canWriteNfc();

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const busy = links.operation !== null;
  const shareHeld = privacy.pending || privacy.failed;
  const linkBlocked = busy || !online || links.fault;
  const shareBlocked = linkBlocked || shareHeld;
  const nfcTitle = links.nfc ? copy.replaceNfc : copy.nfc;
  const actions = {
    create: { title: copy.create, message: copy.confirmCreate },
    rotate: { title: copy.rotate, message: copy.confirmRotate },
    revoke: { title: copy.revoke, message: copy.confirmRevoke },
    revokeQr: { title: copy.revokeQr, message: copy.confirmRevokeQr },
    nfc: { title: nfcTitle, message: links.nfc ? copy.confirmReplaceNfc : copy.confirmNfc },
  };
  const removesLink = confirm === 'revoke' || confirm === 'revokeQr';
  const refresh = () => { if (online) void links.refresh(); };
  const finish = () => {
    if (!confirm || linkBlocked || (!removesLink && shareBlocked)) return;
    ask(null);
    void links.change(confirm);
  };
  const when = (value: string) => new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

  return <div className="emergency-studio">
    <PageHead title={copy.title} subtitle={copy.subtitle}/>
    {!online && <p className="alert amber" role="status">{copy.offline}</p>}
    <Card title={copy.linkStatus} className="studio-hero" action={links.status && !links.fault && (
      <Badge tone={links.count ? 'green' : 'gray'}>{links.count ? t('active') : t('notIssued')}</Badge>
    )}>
      {links.fault && <div className="alert red studio-alert" role="alert">
        <p>{copy.linkProblem}</p>
        <button type="button" className="btn outline" disabled={busy || !online} onClick={refresh}>{copy.checkStatus}</button>
      </div>}
      {links.status && !links.fault && <>
        <dl className="studio-stats">
          <div><dt>{copy.activeLinks}</dt><dd><bdi>{links.count.toLocaleString(locale)}</bdi></dd></div>
          {links.qr && <div><dt>{copy.qrExpiry}</dt><dd><time dateTime={links.qr.expiresAt}>{when(links.qr.expiresAt)}</time></dd></div>}
          {links.nfc && <div><dt>{copy.nfcExpiry}</dt><dd><time dateTime={links.nfc.expiresAt}>{when(links.nfc.expiresAt)}</time></dd></div>}
        </dl>
        <div className="studio-actions">
          {links.qr
            ? <button type="button" className="btn outline" disabled={shareBlocked} onClick={() => ask('rotate')}>{copy.rotate}</button>
            : <button type="button" className="btn primary" disabled={shareBlocked} onClick={() => ask('create')}>{copy.create}</button>}
          {links.qr?.id && <button type="button" className="btn danger" disabled={linkBlocked} onClick={() => ask('revokeQr')}>{copy.revokeQr}</button>}
          {links.count > 0 && <button type="button" className="btn danger" disabled={linkBlocked} onClick={() => ask('revoke')}>{copy.revoke}</button>}
        </div>
      </>}
      <p className="studio-notice muted" role="status">{busy ? links.operation === 'reading' ? copy.checking : copy.updating : links.fault ? null
        : links.lastAction === 'revoke' ? copy.linkRevoked : links.lastAction === 'revokeQr' ? copy.qrRevoked : links.lastAction === 'nfc' ? copy.nfcIssued
        : links.lastAction ? copy.linkIssued : null}</p>
    </Card>
    {!links.status && busy && <SkeletonCards count={2}/>}
    {links.status && <>
      <StudioDetailsEditor locale={locale} online={online} busy={busy || shareHeld} onSaved={refresh}/>
      <StudioPrivacy state={privacy} copy={copy} online={online}/>
      <PatientFirstAidPanel/>
      <div className="studio-columns">
        <StudioShare url={shareBlocked ? null : links.qrUrl} active={Boolean(links.qr)} copy={copy} pending={shareHeld}/>
        <Card title={copy.nfcCard}>
          {supported && !links.nfcUrl && <div className="studio-nfc-issue">
            {links.nfc && <p className="muted">{copy.nfcNotRecoverable}</p>}
            <button type="button" className="btn outline" disabled={shareBlocked} onClick={() => ask('nfc')}>{nfcTitle}</button>
          </div>}
          <NfcWriter url={shareBlocked ? null : links.nfcUrl} disabled={shareBlocked}/>
        </Card>
      </div>
      <StudioHistory entries={links.access} unavailable={links.accessUnavailable || links.fault} copy={copy} locale={locale}
        disabled={busy || !online} refresh={refresh}/>
    </>}
    {confirm && <ConfirmDialog title={actions[confirm].title} confirmLabel={actions[confirm].title}
      message={actions[confirm].message} variant={confirm === 'create' || confirm === 'nfc' && !links.nfc ? 'primary' : 'danger'}
      busy={linkBlocked || (!removesLink && shareBlocked)} onClose={() => ask(null)} onConfirm={finish}/>}
  </div>;
}
