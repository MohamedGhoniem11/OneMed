import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { loadPrivateFirstAid, type PrivateFirstAidTopic } from '../../api/client';
import { Card } from '../../components/ui';

const copy = {
  en: {
    title: 'Private first-aid preparation',
    about: 'Use the conditions saved in your private profile to find relevant preparation tips. This does not add anything to your QR or NFC card. No data is sent to an AI provider.',
    show: 'Use my profile and show tips',
    hide: 'Hide private tips',
    loading: 'Finding tips…',
    empty: 'No matching tips were found. That doesn’t rule out a medical condition.',
    failed: 'Could not load private tips. Try again when you’re online.',
    review: 'For preparation only. These tips have not been reviewed by a OneMed clinician and do not replace your care plan.',
    emergency: 'In an emergency, call 123. Don’t wait for this page.',
  },
  ar: {
    title: 'استعداد خاص للإسعافات الأولية',
    about: 'استخدم الحالات الصحية المسجّلة في ملفك الخاص عشان تشوف نصائح للاستعداد. مش هنضيف أي حاجة لبطاقة الطوارئ أو للرابط، ومش هنبعت بياناتك لأي خدمة ذكاء اصطناعي.',
    show: 'استخدم ملفي واعرض النصائح',
    hide: 'إخفاء النصائح الخاصة',
    loading: 'جاري البحث عن النصائح…',
    empty: 'ما لقيناش نصائح مطابقة. ده مش معناه إن مفيش حالة صحية.',
    failed: 'ما قدرناش نحمّل النصائح الخاصة. جرّب تاني لما الإنترنت يرجع.',
    review: 'للاستعداد فقط. النصائح دي لسه ما راجعهاش طبيب من OneMed، ومش بديل عن خطة طبيبك.',
    emergency: 'في حالة طوارئ، اتصل بالإسعاف على ١٢٣. ما تستناش الصفحة دي.',
  },
};

export function PatientFirstAidPanel() {
  const { i18n } = useTranslation();
  const language = (i18n.resolvedLanguage || i18n.language || 'en').startsWith('ar') ? 'ar' : 'en';
  return <PrivatePanel key={language} language={language}/>;
}

function PrivatePanel({ language }: { language: 'ar' | 'en' }) {
  const c = copy[language];
  const request = useRef<AbortController>();
  const [view, setView] = useState<'closed' | 'loading' | 'ready' | 'error'>('closed');
  const [topics, setTopics] = useState<PrivateFirstAidTopic[]>([]);
  useEffect(() => () => request.current?.abort(), []);

  async function reveal() {
    request.current?.abort();
    const pending = new AbortController();
    request.current = pending;
    setTopics([]);
    setView('loading');
    try {
      const result = await loadPrivateFirstAid(language, pending.signal);
      if (!pending.signal.aborted) {
        setTopics(result.topics);
        setView('ready');
      }
    } catch {
      if (!pending.signal.aborted) setView('error');
    }
  }

  function hide() {
    request.current?.abort();
    setView('closed');
    setTopics([]);
  }

  return <Card title={c.title}>
    <div lang={language === 'ar' ? 'ar-EG' : 'en'} dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <p>{c.about}</p>
      <p><strong>{c.emergency}</strong></p>
      <div className="studio-actions">
        <button type="button" className="btn outline" onClick={() => {
          if (view === 'closed' || view === 'error') void reveal();
          else hide();
        }}>{view === 'closed' || view === 'error' ? c.show : c.hide}</button>
      </div>
      {view === 'loading' && <p role="status">{c.loading}</p>}
      {view === 'error' && <p role="alert">{c.failed}</p>}
      {view === 'ready' && <>
        <p className="muted">{c.review}</p>
        {topics.length === 0 ? <p role="status">{c.empty}</p> : <ul>
          {topics.map((topic) => <li key={topic.reference.url}>
            <h3>{topic.title}</h3>
            <p>{topic.text}</p>
            <a href={topic.reference.url} rel="noreferrer noopener" target="_blank">{topic.reference.label}</a>
          </li>)}
        </ul>}
      </>}
    </div>
  </Card>;
}
