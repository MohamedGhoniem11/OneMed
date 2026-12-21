import { useTranslation } from 'react-i18next';
import type { Medicine, OrderStatus } from '../types';
import './prescription-details.css';

// Read-only presentation of the server state, never transition eligibility.
const progress: readonly Exclude<OrderStatus,'cancelled'>[] = [
  'received','verifying','preparing','ready','handed_over','completed',
];

export function OrderProgress({status}: {status?:OrderStatus|null}) {
  const {t}=useTranslation();
  if (!status || status==='cancelled') return null;
  const current=progress.indexOf(status);
  if (current<0) return null;
  return <ol className="rx-progress" aria-label={t('orderStatus')}>
    {progress.map((step,i)=><li key={step} aria-current={i===current?'step':undefined}
      className={i===current?'rx-progress-current':i<current?'rx-progress-past':undefined}>
      <span className="rx-progress-dot" aria-hidden="true">{i+1}</span><span>{t(step)}</span>
    </li>)}
  </ol>;
}

export function MedicineRows({items}: {items: readonly Medicine[]}) {
  const {t}=useTranslation();
  if (!items.length) return null;
  return <ul className="rx-medicine-list" aria-label={t('medicines')}>
    {items.map((item,i)=><li className="rx-medicine-row" key={i}>
      <strong dir="auto">{item.name}</strong>
      <div className="rx-medicine-pills">
        {(['dosage','frequency','duration','instructions'] as const).map(key=>item[key] && <span className="rx-pill" key={key}>
          <span>{t(key)}: </span><bdi dir="auto">{item[key]}</bdi>
        </span>)}
      </div>
    </li>)}
  </ul>;
}
