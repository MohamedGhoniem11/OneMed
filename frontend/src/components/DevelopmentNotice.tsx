import React from 'react';
import { useTranslation } from 'react-i18next';

import { currentDevelopmentProfile, type DevelopmentProfile } from '../development-profile';

export function DevelopmentNotice({ profile = currentDevelopmentProfile }: { profile?: DevelopmentProfile }) {
  const { i18n } = useTranslation();
  if (profile !== 'demo' && profile !== 'fallback') return null;
  const ar = i18n.language?.startsWith('ar');
  return <aside className="dev-showcase-notice" aria-label={ar ? 'بيئة تجريبية' : 'Demo environment'}>
    <strong>{ar ? 'عرض تجريبي محلي · بيانات وهمية فقط' : 'Local demo · Synthetic data only'}</strong>
    <span>{ar ? 'لا تستخدم بيانات دخول أو معلومات مرضى حقيقية. هذا العرض غير متصل بـ Firebase.' : 'Do not enter real sign-in details or patient information. This demo is not connected to Firebase.'}</span>
    {profile === 'fallback' && <span>{ar ? 'إعدادات التطبيق الرئيسي ناقصة أو غير صالحة. أكمل ملف ‎.env‎ الخاص وأعد تشغيل npm run dev:all.' : 'Main setup is missing or invalid. Complete the private .env file and restart npm run dev:all.'}</span>}
  </aside>;
}
