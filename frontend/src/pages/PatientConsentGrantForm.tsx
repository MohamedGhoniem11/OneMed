import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api/client';
import { localConsentExpiry, type ConsentRecipient, type ConsentScope, type GranteeType, type PatientConsentGrant } from '../api/patient-consent-model';
import { Button, Field, Input, Select } from '../components/ui';
import { consentCopy, recipientNotice, scopeLabel } from './patient-consent-copy';

export type GrantDraft = { recipient: ConsentRecipient; grant: PatientConsentGrant };
type Props = { onReview: (draft: GrantDraft) => void };
type SearchState = {stage:'idle'|'loading'|'error'} | {stage:'ready';items:ConsentRecipient[]};

function GrantDetails({recipient,onReview}:Props & { recipient:ConsentRecipient }) {
  const {i18n} = useTranslation();
  const copy = consentCopy(i18n.language);
  const [scopes,setScopes] = useState<ConsentScope[]>([]);
  const [purpose,setPurpose] = useState('');
  const [localExpiry,setLocalExpiry] = useState('');
  const [badTime,setBadTime] = useState(false);
  const hintId = useId();
  const canReview = scopes.length > 0 && purpose.trim().length > 0 && Boolean(localExpiry);
  const review = (event:FormEvent) => {
    event.preventDefault();
    const expiresAt = localConsentExpiry(localExpiry,Date.now());
    if (!expiresAt) { setBadTime(true); return; }
    const scope = recipient.scopes.filter(s => scopes.includes(s));
    if (!scope.length || !purpose.trim() || purpose.trim().length > 300) return;
    onReview({recipient, grant:{granteeType:recipient.granteeType,granteeId:recipient.granteeId,scope,purpose:purpose.trim(),expiresAt}});
  };
  return <form method="post" autoComplete="off" className="consent-grant-details" onSubmit={review}>
    <p className="alert blue consent-policy">{recipientNotice(copy,recipient.kind)}</p>
    <fieldset className="consent-fieldset" aria-describedby={hintId}>
      <legend>{copy.scope}</legend><p className="hint" id={hintId}>{copy.scopeHint}</p>
      <div className="consent-choices">{recipient.scopes.map(s => <label className="consent-choice" key={s}>
        <input type="checkbox" value={s} checked={scopes.includes(s)} onChange={event => {
          const checked = event.currentTarget.checked;
          setScopes(old => checked ? [...old,s] : old.filter(entry => entry !== s));
        }}/>
        <span>{scopeLabel(copy,s)}{s === 'prescriptions' && <small>{copy.prescriptionHint}</small>}</span>
      </label>)}</div>
    </fieldset>
    <div className="consent-fields">
      <Field label={copy.purpose} hint={copy.purposeHint}><Input dir="auto" value={purpose} maxLength={300} required
        onChange={event => setPurpose(event.currentTarget.value)}/></Field>
      <Field label={copy.expiry} hint={copy.expiryHint} error={badTime ? copy.expiredDraft : undefined}>
        <Input type="datetime-local" step={60} value={localExpiry} required onChange={event => {
          setLocalExpiry(event.currentTarget.value); setBadTime(false);
        }}/>
      </Field>
    </div>
    <Button type="submit" variant="primary" disabled={!canReview}>{copy.review}</Button>
  </form>;
}

const displayKey = (r:ConsentRecipient) => [r.kind,r.name,r.detail || ''].map(s=>s.normalize('NFKC').trim().toLowerCase()).join('|');

export function PatientConsentGrantForm({ onReview }:Props) {
  const {t,i18n} = useTranslation();
  const copy = consentCopy(i18n.language);
  const [type,setType] = useState<GranteeType|''>('');
  const [query,setQuery] = useState('');
  const [search,setSearch] = useState<SearchState>({stage:'idle'});
  const [choice,select] = useState('');
  const groupName = useId();
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(),[]);
  const discardResults = () => {
    request.current?.abort();
    select(''); setSearch({stage:'idle'});
  };
  const queryLength = [...query.trim()].length;
  const lookup = async (e:FormEvent) => {
    e.preventDefault();
    if (!type || queryLength < 2 || queryLength > 80 || search.stage === 'loading') return;
    discardResults();
    const call = new AbortController();
    request.current = call;
    setSearch({stage:'loading'});
    try {
      const items = await api.searchConsentRecipients(type,query.trim(),call.signal);
      if (!call.signal.aborted) setSearch({stage:'ready',items});
    } catch { if (!call.signal.aborted) setSearch({stage:'error'}); }
  };
  const items = search.stage === 'ready' ? search.items : [];
  const identities = items.map(displayKey);
  const ambiguous = new Set(identities.filter((key,index)=>identities.indexOf(key)!==index));
  const chosen = items.find(r => r.granteeId === choice && !ambiguous.has(displayKey(r)));
  if (api.API_MODE === 'demo') return <p className="alert blue">{copy.serverOnly}</p>;
  return <div className="consent-create">
    <form method="post" autoComplete="off" className="consent-search" onSubmit={event=>void lookup(event)}>
      <Field label={copy.type}><Select value={type} required onChange={event => {
        discardResults(); setType(event.currentTarget.value as GranteeType|''); setQuery('');
      }}>
        <option value="">{copy.typePlaceholder}</option><option value="doctor">{t('doctor')}</option><option value="institution">{t('institution')}</option>
      </Select></Field>
      <Field label={copy.nameSearch} hint={copy.searchHint}><Input type="search" dir="auto" value={query} maxLength={160} disabled={!type}
        onChange={event => { discardResults(); setQuery(event.currentTarget.value); }}/></Field>
      <Button type="submit" variant="outline" disabled={!type || queryLength < 2 || queryLength > 80 || search.stage==='loading'}>{copy.search}</Button>
    </form>
    <div role="status" aria-live="polite">
      {search.stage==='loading' && copy.searching}
      {search.stage==='ready' && (items.length ? copy.choose : copy.noMatches)}
    </div>
    {search.stage==='error' && <p className="alert red" role="alert">{copy.searchError}</p>}
    {items.length > 0 && <fieldset className="consent-fieldset"><legend className="sr-only">{copy.choose}</legend>
      <div className="consent-choices">{items.map(r => <label className="consent-choice" key={r.granteeId}>
        <input type="radio" name={groupName} value={r.granteeId} checked={r.granteeId===choice} disabled={ambiguous.has(displayKey(r))}
          onChange={()=>select(r.granteeId)}/>
        <span><bdi>{r.name}</bdi><small>{copy.kinds[r.kind]}{r.detail && <> · <bdi>{r.detail}</bdi></>}</small></span>
      </label>)}</div>
      {ambiguous.size > 0 && <p className="hint">{copy.ambiguous}</p>}
    </fieldset>}
    {chosen && <GrantDetails key={chosen.granteeType + ':' + chosen.granteeId} recipient={chosen} onReview={onReview}/>}
  </div>;
}
