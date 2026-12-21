import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api/client';
import { consentExpiry, consentStatus, priorConsentGrant, type PatientConsentRow } from '../api/patient-consent-model';
import { Badge, Button, Card, DataTable, Empty, Modal, SkeletonCards, StatusBadge, useToast } from '../components/ui';
import { PatientConsentGrantForm, type GrantDraft } from './PatientConsentGrantForm';
import { consentCopy, recipientNotice, scopeLabel } from './patient-consent-copy';

type View = { kind:'loading' | 'failed' } | { kind:'success'; rows:PatientConsentRow[] };
type Proposal = { kind:'revoke' | 'grant'; row:PatientConsentRow } | { kind:'new'; draft:GrantDraft };

export function PatientConsentTable() {
  const {t,i18n} = useTranslation();
  const {toast} = useToast();
  const copy = consentCopy(i18n.language);
  const [view,setView] = useState<View>({kind:'loading'});
  const [revision,setRevision] = useState(0);
  const [editor,setEditor] = useState(false);
  const [rowLimit,setRowLimit] = useState(25);
  const [proposal,propose] = useState<Proposal>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<'change'|'time'>();
  const [,tick] = useState(0);
  const inFlight = useRef(false);
  const live = useRef(false);
  const editorId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; },[]);
  useEffect(() => {
    const request = new AbortController();
    void api.listPatientConsents(request.signal).then(rows => {
      if (!request.signal.aborted) setView({kind:'success',rows});
    }).catch(() => { if (!request.signal.aborted) setView({kind:'failed'}); });
    return () => request.abort();
  },[revision]);
  useEffect(() => {
    if (view.kind!=='success') return;
    if (returnFocus.current) { returnFocus.current=false; toggle.current?.focus(); }
    let timer:number|undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      const next = view.rows.reduce((soonest,row)=>{
        const time = consentExpiry(row);
        return time!==undefined && time>current ? Math.min(soonest,time) : soonest;
      },Infinity);
      if (Number.isFinite(next)) timer = window.setTimeout(update, Math.min(2147483647,next-current+1));
    };
    function update() { tick(n=>n+1); schedule(); }
    schedule();
    document.addEventListener('visibilitychange',update);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange',update); };
  },[view]);

  const refresh = () => { setView({kind:'loading'}); setRevision(n => n + 1); };
  const rows = view.kind === 'success' ? view.rows : [];
  const now = Date.now();
  const active:PatientConsentRow[] = [], history:PatientConsentRow[] = [];
  for (const row of rows) (consentStatus(row,now)==='active' ? active : history).push(row);
  const visibleRows = [...active,...history].slice(0,rowLimit);
  const expiryLabel = (expiresAt:string|null) => {
    const expiry = consentExpiry({expiresAt});
    return expiry === undefined ? (expiresAt == null ? copy.noExpiry : t('notRecorded'))
      : <time dateTime={new Date(expiry).toISOString()}>{new Intl.DateTimeFormat(i18n.language,{
        year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short',
      }).format(expiry)}</time>;
  };
  const scopeList = (values:unknown) => {
    const scopes = Array.isArray(values) ? values.filter(s=>typeof s==='string' && s.trim()) : [];
    return scopes.length ? <ul className="patient-scope-list">{scopes.map((s,index)=><li key={index}><bdi>{scopeLabel(copy,s)}</bdi></li>)}</ul>
      : <span className="muted">{t('notRecorded')}</span>;
  };
  const apply = async () => {
    if (inFlight.current || !proposal || view.kind!=='success') return;
    const current = Date.now();
    const input = proposal.kind==='new' ? proposal.draft.grant : proposal.kind==='grant' ? priorConsentGrant(proposal.row,rows,current) : undefined;
    if (proposal.kind==='new' && !(Date.parse(proposal.draft.grant.expiresAt)>current)) {
      propose(undefined); setError('time'); return;
    }
    if (proposal.kind==='grant' && !input || proposal.kind==='revoke' && consentStatus(proposal.row,current)!=='active') {
      propose(undefined); refresh(); return;
    }
    inFlight.current = true;
    setBusy(true); setError(undefined);
    try {
      if (input) await api.grantConsent(input);
      else if (proposal.kind==='revoke') await api.revokeConsentApi(proposal.row.id,t('patientRequest'));
      if (live.current) toast(proposal.kind==='new' ? copy.granted : proposal.kind==='grant' ? copy.renewed : copy.revoked);
    } catch {
      if (live.current) setError('change');
    } finally {
      inFlight.current = false;
      if (live.current) {
        returnFocus.current = true;
        setBusy(false); propose(undefined); setEditor(false); refresh();
      }
    }
  };
  const reviewed = proposal?.kind==='new' ? { ...proposal.draft.grant, granteeName:proposal.draft.recipient.name,
    granteeKind:proposal.draft.recipient.kind } : proposal?.row;
  const kind = reviewed?.granteeType==='doctor' ? 'doctor' : reviewed?.granteeKind;
  const closeReview = () => { if (!inFlight.current) propose(undefined); };

  return <>
    <Card title={copy.newTitle}>
      <p className="muted">{copy.newIntro}</p>
      <Button ref={toggle} aria-expanded={editor} aria-controls={editorId} variant="outline" disabled={busy || view.kind!=='success'}
        onClick={()=>{setEditor(!editor); setError(undefined);}}>{editor ? copy.close : copy.open}</Button>
      <div id={editorId} hidden={!editor}>
        {editor && <PatientConsentGrantForm onReview={draft=>{setError(undefined); propose({kind:'new',draft});}}/>}
      </div>
      {error==='time' && <p className="alert red" role="alert">{copy.expiredDraft}</p>}
    </Card>
    <Card title={copy.history} pad={false}>
      {error==='change' && <p className="alert red" role="alert">{copy.updateFailed}</p>}
      {view.kind==='loading' && <div role="status" aria-busy="true"><span className="sr-only">{t('loading')}</span><SkeletonCards count={1}/></div>}
      {view.kind==='failed' && <div className="alert red patient-panel-meta" role="alert">
        <span>{copy.unavailable}</span><Button variant="outline" onClick={refresh}>{t('retry')}</Button>
      </div>}
      {view.kind==='success' && (rows.length ? <>
        <DataTable caption={t('consents')} responsive="stack">
          <thead role="rowgroup"><tr role="row">{['name','role','scope','purpose','status','expires','action'].map(key=><th key={key} scope="col" role="columnheader">{t(key)}</th>)}</tr></thead>
          <tbody role="rowgroup">{visibleRows.map(row => {
            const status = consentStatus(row,now);
            const regrant = Boolean(priorConsentGrant(row,rows,now));
            return <tr role="row" key={row.id}>
              <td role="cell" data-label={t('name')}><bdi>{row.granteeName||t('notRecorded')}</bdi></td>
              <td role="cell" data-label={t('role')}>{row.granteeKind && Object.prototype.hasOwnProperty.call(copy.kinds,row.granteeKind)
                ? copy.kinds[row.granteeKind] : ['doctor','institution'].includes(row.granteeType) ? t(row.granteeType) : t('notRecorded')}</td>
              <td role="cell" data-label={t('scope')}>{scopeList(row.scope)}</td>
              <td role="cell" data-label={t('purpose')}><bdi>{row.purpose||t('notRecorded')}</bdi></td>
              <td role="cell" data-label={t('status')}><span>{status==='expired' ? <Badge tone="gray">{t('expired')}</Badge> : <StatusBadge status={status}/>}</span></td>
              <td role="cell" data-label={t('expires')}><bdi>{expiryLabel(row.expiresAt)}</bdi></td>
              <td role="cell" data-label={t('action')}><span>{status==='active' || regrant
                ? <Button size="compact" variant="outline" disabled={busy}
                  onClick={()=>propose({kind:status==='active' ? 'revoke' : 'grant',row})}>
                  {t(status==='active' ? 'revoke' : 'grant')}
                </Button> : copy.noAction}</span></td>
            </tr>;
          })}</tbody>
        </DataTable>
        {rowLimit<rows.length && <div className="patient-consent-guidance"><Button variant="outline" onClick={()=>setRowLimit(n=>n+25)}>
          {copy.more}
        </Button></div>}
        <p className="hint patient-consent-guidance">{copy.request}</p>
      </> : <Empty message={copy.empty}/>)}
    </Card>
    {proposal && reviewed && <Modal title={proposal.kind==='new' ? copy.newReview : copy[proposal.kind]}
      initialFocusRef={cancel} onClose={closeReview} footer={<>
        <Button ref={cancel} variant="outline" disabled={busy} onClick={closeReview}>{t('cancel')}</Button>
        <Button variant={proposal.kind==='revoke' ? 'danger' : 'primary'} aria-busy={busy} disabled={busy} onClick={()=>void apply()}>
          {proposal.kind==='new' ? copy.confirm : t(proposal.kind)}
        </Button>
      </>}>
      <p>{proposal.kind==='new' ? copy.confirmIntro : proposal.kind==='grant' ? copy.grantNotice : copy.revokeNotice}</p>
      <dl className="consent-review">
        <dt>{copy.recipient}</dt><dd><bdi>{reviewed.granteeName||t('notRecorded')}</bdi>{' · '}
          {kind && Object.prototype.hasOwnProperty.call(copy.kinds,kind) ? copy.kinds[kind] : t('institution')}
          {proposal.kind==='new' && proposal.draft.recipient.detail && <> · <bdi>{proposal.draft.recipient.detail}</bdi></>}</dd>
        <dt>{copy.permissions}</dt><dd>{scopeList(reviewed.scope)}</dd>
        <dt>{copy.purpose}</dt><dd><bdi>{reviewed.purpose||t('notRecorded')}</bdi></dd>
        <dt>{copy.expiry}</dt><dd><bdi>{expiryLabel(reviewed.expiresAt)}</bdi></dd>
      </dl>
      <p className="alert blue consent-policy">{recipientNotice(copy,kind)}</p>
      {proposal.kind!=='revoke' && <p className="hint">{copy.emergencyNote}</p>}
    </Modal>}
  </>;
}
