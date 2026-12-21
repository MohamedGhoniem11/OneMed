import { ArrowRight, KeyRound, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { EmergencyDetails } from '../../components/EmergencyDetails';
import { PublicFrame } from './PublicFrame';
import { usePublicCopy } from './copy';

const EXAMPLE = Object.freeze({ bloodGroup: 'O+' });

export function Landing() {
  const { copy: c, language } = usePublicCopy();
  const { session } = useAuth();
  const number = new Intl.NumberFormat(language);
  const primary = session ? { to: '/app', label: c.dashboard } : { to: '/register', label: c.signUp };
  const signIn = !session && <Link className="btn outline public-button public-header-sign-in" to="/login">{c.signIn}</Link>;
  return <PublicFrame kind="landing" navigation={
    <nav className="public-index" aria-label={c.nav}>
      <a href="#features">{c.tabRoles}</a><a href="#emergency-id">{c.tabEmergency}</a><a href="#how-it-works">{c.tabHow}</a>
    </nav>
  } action={signIn}>
    <section className="public-hero" aria-labelledby="public-hero-title">
      <div className="public-container public-hero__spread">
        <header className="public-hero__content">
          <h1 id="public-hero-title">{c.headline}</h1>
          <p>{c.intro}</p>
          <div className="public-hero__actions">
            <Link className="btn primary public-button" to={primary.to}>{primary.label}<ArrowRight className="public-arrow" size={18} aria-hidden="true"/></Link>
            {!session && <Link className="btn outline public-button public-hero-sign-in" to="/login">{c.signIn}</Link>}
            <a className="public-learn" href="#how-it-works">{c.tabHow}</a>
          </div>
          <p className="public-disclosure"><ShieldCheck size={17} aria-hidden="true"/>{c.prototype}</p>
        </header>
        <figure className="public-proof" data-testid="public-emergency-demo" aria-labelledby="public-demo-title">
          <figcaption>
            <div className="public-proof__name"><span className="badge gray">{c.demo}</span><h2 id="public-demo-title">{c.demoTitle}</h2></div>
            <p>{c.demoNote}</p>
          </figcaption>
          <EmergencyDetails visible={EXAMPLE} preview/>
        </figure>
      </div>
    </section>

    <section className="public-container public-roles" id="features" aria-labelledby="public-roles-title">
      <header className="public-section-lead"><h2 id="public-roles-title">{c.careTitle}</h2><p>{c.careIntro}</p></header>
      <dl className="public-roles__list" id="solutions">
        {c.roles.map(([name, description]) => <div key={name}><dt>{name}</dt><dd>{description}</dd></div>)}
      </dl>
    </section>

    <section className="public-trust" id="emergency-id" aria-labelledby="public-emergency-title">
      <div className="public-container public-trust__grid">
        <article>
          <h2 id="public-emergency-title">{c.emergencyTitle}</h2>
          <p>{c.emergencyBody}</p><p>{c.emergencyFoot}</p>
        </article>
        <article>
          <KeyRound size={24} aria-hidden="true"/>
          <h2>{c.privacyTitle}</h2><p>{c.privacyBody}</p><Link to="/privacy">{c.privacy}</Link>
        </article>
      </div>
    </section>

    <section className="public-container public-how" id="how-it-works" aria-labelledby="public-how-title">
      <header className="public-section-lead"><h2 id="public-how-title">{c.howTitle}</h2></header>
      <ol>{c.how.map(([name, description], i) => <li key={name}>
        <span aria-hidden="true">{number.format(i + 1)}</span><div><h3>{name}</h3><p>{description}</p></div>
      </li>)}</ol>
    </section>

    <section className="public-closing">
      <div className="public-container public-closing__inner">
        <div><h2>{c.endTitle}</h2><p>{c.endBody}</p></div>
        <Link className="btn primary public-button" to={primary.to}>{primary.label}<ArrowRight className="public-arrow" size={18} aria-hidden="true"/></Link>
      </div>
    </section>
  </PublicFrame>;
}
