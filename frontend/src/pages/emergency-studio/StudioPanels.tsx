import { useEffect, useId, useState } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, Card, CopyButton, Switch } from '../../components/ui';
import { EmergencyAssistantLaunch, EmergencyDetails } from '../../components/EmergencyDetails';
import type { EmergencyStudioSnapshot } from '../../api/client';
import type { StudioCopy } from './studioCopy';
import { privacyKeys, type useEmergencyPrivacy } from './useEmergencyPrivacy';

type PrivacyState = ReturnType<typeof useEmergencyPrivacy>;

export function StudioPrivacy({ state, copy, online }: {
  state: PrivacyState; copy: StudioCopy; online: boolean;
}) {
  const { t } = useTranslation();
  const hint = useId();
  const nameId = useId();
  const privacy = state.privacy;
  if (!privacy) return null;

  return <div className="studio-columns">
    <Card title={copy.privacy} className="studio-privacy">
      <p className="muted" id={hint}>{copy.privacyHint}</p>
      <label className="studio-name-choice" htmlFor={nameId}>{copy.nameVisibility}
        <select id={nameId} className="input" disabled={!online} aria-describedby={nameId + '-hint'}
          value={(state.changes.showFullName ?? privacy.settings.showFullName) ? 'full' :
            (state.changes.showInitials ?? privacy.settings.showInitials) ? 'initials' : 'hidden'}
          onChange={event => {
            const choice = event.currentTarget.value;
            if (choice === 'hidden' || choice === 'initials' || choice === 'full') state.chooseName(choice);
          }}>
          <option value="hidden">{copy.hideName}</option>
          <option value="initials">{copy.showInitials}</option>
          <option value="full">{copy.showFullName}</option>
        </select>
      </label>
      <small id={nameId + '-hint'} className="muted">{copy.shareNameHint}</small>
      {!state.pending && privacy.settings.showFullName && (!privacy.visible.sharedName?.en || !privacy.visible.sharedName?.ar) &&
        <p><a href="/app/patient/settings">{copy.addName}</a></p>}
      <div className="studio-switches" role="group" aria-label={copy.privacy} aria-describedby={hint}>
        {privacyKeys.filter(key => key !== 'showFullName' && key !== 'showInitials').map(key => <Switch key={key} className="studio-switch" label={copy[key]}
          checked={state.changes[key] ?? privacy.settings[key] ?? false} disabled={!online}
          onChange={enabled => state.choose(key, enabled)}/>)}
      </div>
      {state.failed ? <div className="alert red studio-alert" role="alert">
        <p>{copy.saveProblem}</p>
        <button type="button" className="btn outline" disabled={!online} onClick={state.retry}>{t('retry')}</button>
      </div> : <p className="studio-notice muted" role="status">{state.pending ? copy.saving : state.saved ? copy.saved : null}</p>}
    </Card>
    <Card title={copy.preview} className="studio-preview">
      <section aria-label={copy.preview} aria-busy={state.pending && online && !state.failed}>
        <p className="muted">{copy.previewNote}</p>
        {state.pending || state.failed ? <p className="studio-preview-wait muted">{copy.previewWaiting}</p> : <>
          <EmergencyDetails visible={privacy.visible} emergencyNumber={privacy.emergencyNumber} preview/>
          {privacy.settings.aiChatbotEnabled && <EmergencyAssistantLaunch preview/>}
        </>}
      </section>
    </Card>
  </div>;
}

export function StudioShare({ url, active, copy, pending }: {
  url: string | null; active: boolean; copy: StudioCopy; pending: boolean;
}) {
  return <Card title={copy.share}>
    {url ? <StudioQr key={url} url={url} copy={copy}/>
      : <p className="muted">{pending ? copy.previewWaiting : active ? copy.qrNotRecoverable : copy.firstQr}</p>}
  </Card>;
}

function StudioQr({ url, copy }: {url: string; copy: StudioCopy}) {
  const { t } = useTranslation();
  const [image, setImage] = useState('');
  const [failed, setFailed] = useState(false);
  const id = useId();
  useEffect(() => {
    let live = true;
    void import('qrcode').then(({ default: qr }) => qr.toDataURL(url, { width: 320, margin: 4 }))
      .then(data => { if (live) setImage(data); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [url]);
  return <div className="studio-qr">
    {image ? <img width={200} height={200} src={image} alt={copy.qrAlt}/>
      : <p role="status">{failed ? copy.qrProblem : t('generating')}</p>}
    <div className="studio-link-field">
      <label htmlFor={id}>{copy.rawLink}</label>
      <input id={id} className="input" type="text" dir="ltr" readOnly value={url} autoComplete="off"
        spellCheck={false} onFocus={e => e.currentTarget.select()}/>
    </div>
    <div className="studio-actions">
      <CopyButton value={url} label={copy.copyLink}/>
      {image && <a className="btn outline" href={image} download="onemed-emergency.png">
        <Download size={16} aria-hidden="true"/>{t('downloadQr')}
      </a>}
    </div>
    <p className="muted">{copy.copyHint}</p>
  </div>;
}

export function StudioHistory({ entries, unavailable, copy, locale, disabled, refresh }: {
  entries: EmergencyStudioSnapshot['access']; unavailable: boolean; copy: StudioCopy; locale: string;
  disabled: boolean; refresh: () => void;
}) {
  const sources: Record<string, string> = {
    qr_link: copy.sourceQr, nfc_link: copy.sourceNfc, clinician: copy.sourceClinician,
  };
  return <Card title={copy.history} className="studio-history" action={
    <button type="button" className="btn sm outline" disabled={disabled} onClick={refresh}>{copy.refreshHistory}</button>
  }>
    <p className="muted">{copy.historyHint}</p>
    {unavailable ? <p className="studio-notice" role="status">{copy.historyUnavailable}</p>
    : !entries.length ? <p className="studio-notice muted">{copy.historyEmpty}</p> : <ul className="studio-history-list">
      {entries.slice(0, 20).map((item, i) => <li key={i}>
        <span><ShieldCheck size={16} aria-hidden="true"/><Badge tone="gray">{sources[item.source] ?? copy.sourceUnknown}</Badge></span>
        {item.createdAt && Number.isFinite(Date.parse(item.createdAt))
          ? <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}</time>
          : <span className="muted">{copy.timeUnavailable}</span>}
      </li>)}
    </ul>}
  </Card>;
}
