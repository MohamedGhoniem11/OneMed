import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShieldCheck, Clock, AlertTriangle } from 'lucide-react';
import * as api from '../api/client';
import { CONSENT_SCOPES } from '../api/patient-consent-model';
import { useAuth } from '../auth/AuthContext';
import { Badge, useToast } from '../components/ui';
import { consentCopy, scopeLabel } from './patient-consent-copy';
import { AuthFrame } from './public-ui/PublicFrame';
import { usePublicCopy } from './public-ui/copy';

interface Connection { doctorName: string; scope: string[]; purpose: string; expiresAt: string; accepted: boolean }

/** A different link must never inherit a previous link’s preview or acceptance state. */
export function ConsentQrPage({token}:{token:string}) {
  const {session} = useAuth();
  return <ConsentQrRequest key={(session?.user.uid || 'visitor') + ':' + token} token={token}/>;
}

function ConsentQrRequest({ token }: { token: string }) {
  const { t } = useTranslation();
  const { language, copy } = usePublicCopy();
  const labels = consentCopy(language);
  const { session } = useAuth();
  const { toast } = useToast();
  const [conn,setConn] = useState<Connection|null>(null);
  const [granted,setGranted] = useState(false);
  const [error,setError] = useState<'invalid'|'unconfirmed'>();
  const [busy,setBusy] = useState(false);
  const inFlight = useRef(false);
  const live = useRef(false);
  useEffect(() => {
    let current = true;
    live.current = true;
    void api.resolveConnection(token).then(result => {
      if (!current) return;
      const {doctorName,scope,purpose,expiresAt,accepted} = result ?? {};
      if (result?.valid!==true || typeof doctorName!=='string' || !doctorName.trim() || typeof purpose!=='string' || !purpose.trim()
        || (token && (doctorName.includes(token) || purpose.includes(token)))
        || !Array.isArray(scope) || !scope.length || !scope.every(s=>CONSENT_SCOPES.some(known=>known===s))
        || new Set(scope).size!==scope.length || typeof accepted!=='boolean'
        || typeof expiresAt!=='string' || !(Date.parse(expiresAt)>Date.now())) {
        setError('invalid'); return;
      }
      setConn({doctorName,scope,purpose,expiresAt,accepted});
    }).catch(() => { if (current) setError('invalid'); });
    return () => { current = false; live.current = false; };
  }, [token]);
  const grant = async () => {
    if (session?.user.role!=='patient' || !conn || conn.accepted || granted || error || inFlight.current) return;
    if (Date.parse(conn.expiresAt)<=Date.now()) { setError('invalid'); return; }
    inFlight.current = true; setBusy(true);
    try {
      const result = await api.acceptConnection(token);
      if (!live.current) return;
      const row = result?.consent;
      if (!row?.id || row.status!=='active' || row.patientId!==session.user.uid || row.granteeType!=='doctor'
        || !Array.isArray(row.scope) || row.scope.length!==conn.scope.length || !conn.scope.every(s=>row.scope.includes(s))
        || row.purpose!==conn.purpose || Date.parse(row.expiresAt)!==Date.parse(conn.expiresAt)) {
        setError('unconfirmed'); return;
      }
      setGranted(true); toast(t('consentGranted'));
    } catch { if (live.current) setError('unconfirmed'); }
    finally { inFlight.current=false; if(live.current) setBusy(false); }
  };
  const expiry = conn ? new Date(conn.expiresAt) : null;
  return <AuthFrame title={t('consentPrompt')} description={copy.consentNote} historyBack>
    <div className="auth-body public-consent">
      {error && <p className="alert red" role="alert"><AlertTriangle size={16} aria-hidden="true"/>
        {error==='invalid' ? copy.consentInvalid : copy.consentUnconfirmed}</p>}
      {conn && error!=='invalid' && <>
        <p className="alert blue"><ShieldCheck size={16} aria-hidden="true"/> <strong><bdi>{conn.doctorName}</bdi></strong> {t('consentAccessRequest')}</p>
        <p>{labels.permissions}: <bdi>{conn.scope.map(s=>scopeLabel(labels,s)).join(language==='ar'?'، ':', ')}</bdi>. {t('consentAccessNote')}</p>
        {conn.scope.includes('prescriptions') && <p className="hint">{labels.prescriptionHint}</p>}
        <p>{labels.purpose}: <bdi>{conn.purpose}</bdi></p>
        {expiry && <p className="disclaimer"><Clock size={16} aria-hidden="true"/> {copy.consentExpiry}{' '}
          <time dateTime={expiry.toISOString()}>{new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'long'}).format(expiry)}</time></p>}
        {session?.user.role !== 'patient' && !conn.accepted && <div className="alert amber public-consent__sign-in">
          <p>{t('signInAsPatientNotice')} {copy.consentReopen}</p>
          <Link to="/login" className="btn outline public-button">{t('login')}</Link>
        </div>}
        {conn.accepted && <p role="status">{copy.consentUsed}</p>}
        {!granted && !conn.accepted && !error && <button type="button" className="btn primary btn-block" onClick={()=>void grant()}
          aria-busy={busy} disabled={busy || session?.user.role!=='patient'}>{t('grantConsent')}</button>}
        {granted && <Badge tone="green">{t('consentGrantedBadge')}</Badge>}
      </>}
      {(granted || conn?.accepted || error==='unconfirmed') && session?.user.role==='patient' &&
        <Link className="btn primary" to="/app/patient/consents">{labels.history}</Link>}
      {!conn && !error && <p role="status">{t('resolvingQr')}</p>}
    </div>
  </AuthFrame>;
}
