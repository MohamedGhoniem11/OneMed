import { useTranslation } from 'react-i18next';
import { Skeleton } from '../../components/ui';

export function LoadState({ online, error, refresh, data }: {
  online: boolean; error: string; refresh: () => void; data?: unknown;
}) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language.startsWith('ar');
  if (!online) return <p className="alert amber" role="status">{ar
    ? 'الاتصال غير متاح. سنحاول التحديث عند عودته.' : 'Offline. Updates resume when you reconnect.'}</p>;
  if (error) return <div className="alert red thread-inline-alert" role="alert">
    <span>{ar ? 'تعذر تحميل التحديثات.' : 'Could not load updates.'}</span>
    <button className="btn outline" type="button" onClick={refresh}>{t('retry')}</button>
  </div>;
  if (data === undefined) return <div aria-busy="true" role="status"><Skeleton lines={3}/></div>;
  return null;
}
