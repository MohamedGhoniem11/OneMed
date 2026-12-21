import { PublicFrame } from './PublicFrame';
import { usePublicCopy } from './copy';

export function NotFoundPage() {
  const { language } = usePublicCopy();
  const text = language === 'ar'
    ? { missing:'الصفحة غير موجودة', home:'الصفحة الرئيسية' }
    : { missing:'Page not found', home:'Home' };
  return <PublicFrame>
    <section className="public-container public-entry" aria-labelledby="public-missing-title">
      <div className="public-entry__card">
        <header className="public-entry__heading"><h1 id="public-missing-title">404</h1><p>{text.missing}</p></header>
        <div className="auth-body"><a className="btn primary" href="/">{text.home}</a></div>
      </div>
    </section>
  </PublicFrame>;
}
