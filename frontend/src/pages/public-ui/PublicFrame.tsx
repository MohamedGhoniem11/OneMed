import { Languages } from 'lucide-react';
import { OneMedLogo } from '../../components/OneMedLogo';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BackButton } from '../../components/ui';
import { setLang } from '../../i18n';
import { usePublicCopy } from './copy';

type FrameProps = { children: ReactNode; kind?: 'landing' | 'entry' | 'reading'; navigation?: ReactNode; action?: ReactNode };
export function PublicFrame({ children, kind = 'entry', navigation, action }: FrameProps) {
  const { language, copy } = usePublicCopy();
  const alternate = language === 'ar' ? 'en' : 'ar';
  return <div className={'public-frame public-frame--' + kind}>
    <a href="#public-main" className="skip-link">{copy.skip}</a>
    <header className="public-frame__header">
      <div className="public-container public-frame__navigation">
        <Link to="/" className="public-brand" aria-label={copy.home}>
          <OneMedLogo decorative/>
        </Link>
        {navigation}
        <div className="public-frame__actions">
          <button type="button" className="btn outline public-button public-locale" onClick={() => setLang(alternate)}>
            <Languages size={16} aria-hidden="true"/><span lang={alternate}>{alternate === 'ar' ? 'العربية' : 'English'}</span>
          </button>
          {action}
        </div>
      </div>
    </header>
    <main tabIndex={-1} id="public-main">{children}</main>
    <footer className="public-frame__footer">
      <div className="public-container public-frame__foot-content">
        <div><OneMedLogo/><p>{copy.prototypeShort}</p></div>
        <nav aria-label={copy.policies}><Link to="/privacy">{copy.privacy}</Link><Link to="/terms">{copy.terms}</Link></nav>
      </div>
    </footer>
  </div>;
}

export function AuthFrame({ title, description, onBack, children, lead, historyBack = false }: {
  title: string; description?: string; onBack?: () => void; children: ReactNode; lead?: ReactNode; historyBack?: boolean;
}) {
  return <PublicFrame>
    <section className="public-container public-entry" aria-labelledby="public-entry-title">
      <div className="public-entry__return">
        {onBack ? <BackButton fallback="/" onClick={onBack}/> : <BackButton fallback="/" to={historyBack ? undefined : "/"}/>}
      </div>
      <div className="public-entry__card">
        <header className="public-entry__heading">
          <h1 id="public-entry-title">{title}</h1>
          {description && <p>{description}</p>}
          {lead}
        </header>
        {children}
      </div>
    </section>
  </PublicFrame>;
}
