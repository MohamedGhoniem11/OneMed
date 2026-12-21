import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { PublicFrame } from './public-ui/PublicFrame';

const copy = {
  en: {
    title: 'This prescription link has expired',
    body: 'OneMed no longer opens prescriptions from links. Sign in and go to Prescriptions to choose a pharmacy or see an order.',
    prescriptions: 'Go to prescriptions',
    signIn: 'Sign in',
    portal: 'Go to my portal',
  },
  ar: {
    title: '\u0627\u0646\u062a\u0647\u062a \u0635\u0644\u0627\u062d\u064a\u0629 \u0631\u0627\u0628\u0637 \u0627\u0644\u0648\u0635\u0641\u0629',
    body: '\u0644\u0645 \u064a\u0639\u062f OneMed \u064a\u0641\u062a\u062d \u0627\u0644\u0648\u0635\u0641\u0627\u062a \u0645\u0646 \u0627\u0644\u0631\u0648\u0627\u0628\u0637. \u0633\u062c\u0651\u0644 \u062f\u062e\u0648\u0644\u0643 \u0648\u0627\u0641\u062a\u062d \u0642\u0633\u0645 \u0627\u0644\u0648\u0635\u0641\u0627\u062a \u0644\u0627\u062e\u062a\u064a\u0627\u0631 \u0635\u064a\u062f\u0644\u064a\u0629 \u0623\u0648 \u0645\u062a\u0627\u0628\u0639\u0629 \u0637\u0644\u0628.',
    prescriptions: '\u0627\u0641\u062a\u062d \u0627\u0644\u0648\u0635\u0641\u0627\u062a',
    signIn: '\u0633\u062c\u0651\u0644 \u0627\u0644\u062f\u062e\u0648\u0644',
    portal: '\u0627\u0641\u062a\u062d \u0628\u0648\u0627\u0628\u062a\u064a',
  },
};

/** Old links explain the transition, but are never read, copied, or sent to the API. */
export function FulfillmentPage() {
  const { session } = useAuth();
  const { i18n } = useTranslation();
  const text = copy[i18n.language.startsWith('ar') ? 'ar' : 'en'];
  const patient = session?.user.role === 'patient';
  const path = patient ? '/app/patient/prescriptions' : session ? '/app' : '/login';
  return (
    <PublicFrame>
      <section className="public-container public-entry" aria-labelledby="retired-link-heading">
        <div className="public-entry__card">
          <header className="public-entry__heading"><h1 id="retired-link-heading">{text.title}</h1></header>
          <div className="auth-body"><p>{text.body}</p>
            <Link className="btn primary" to={path}>{patient ? text.prescriptions : session ? text.portal : text.signIn}</Link>
          </div>
        </div>
      </section>
    </PublicFrame>
  );
}
