import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getDoctorWorkspaceReadiness } from '../api/client';
import { useAuth } from './AuthContext';

type State = 'loading' | 'verified' | 'pending' | 'error';

/** Accepting an invitation creates an account, not professional verification. */
export function DoctorLandingGate({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { t } = useTranslation();
  const uid = session?.user.uid;
  const [check, setCheck] = useState<{ uid?: string; state: State }>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const state = check.uid === uid ? check.state : 'loading';

  useEffect(() => {
    if (!uid) return;
    let active = true;
    void getDoctorWorkspaceReadiness().then(verified => {
      if (active) setCheck({ uid, state: verified ? 'verified' : 'pending' });
    }).catch(() => { if (active) setCheck({ uid, state: 'error' }); });
    return () => { active = false; };
  }, [uid, attempt]);

  if (state === 'verified') return <>{children}</>;
  if (state === 'loading') return <p role="status" aria-busy="true">{t('doctorVerificationChecking')}</p>;
  return <section className="card" aria-labelledby="doctor-verification-title">
    <h1 id="doctor-verification-title">{t(state === 'pending' ? 'doctorVerificationPending' : 'doctorVerificationUnknown')}</h1>
    <p>{t('doctorVerificationExplanation')}</p>
    <div className="admin-toolbar">
      <button className="btn outline" type="button" onClick={() => {
        setCheck({ uid, state: 'loading' });
        setAttempt(value => value + 1);
      }}>{t('doctorVerificationRecheck')}</button>
      <Link className="btn outline" to="/app/doctor/settings">{t('settings')}</Link>
    </div>
  </section>;
}
