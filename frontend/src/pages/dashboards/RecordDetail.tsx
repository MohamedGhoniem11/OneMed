import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../api/client';
import { getDashboardRecord, type DashboardRecord } from '../../api/care-dashboard';
import { AdminDialog, AdminProblem } from '../admin/shared';
import { RecordClarifications } from '../clinical/RecordClarifications';
import { recordClarificationTypes } from '../clinical/clinical-source-copy';
import './dashboard-record.css';

const strings = {
  en: {
    title: 'Source record', loading: 'Loading the authorized source record…',
    failure: 'The source record could not be opened.', forbidden: 'You no longer have access to this source record.',
    date: 'Recorded date (UTC)', institution: 'Source institution', modality: 'Modality', format: 'Source format',
    measure: 'Measurement', value: 'Recorded value', unit: 'Unit', reference: 'Recorded reference',
    unknown: 'Not recorded', lower:'Lower bound', upper:'Upper bound',
  },
  ar: {
    title: 'السجل المصدر', loading: 'جارٍ تحميل السجل المصرح به…',
    failure: 'تعذر فتح السجل المصدر.', forbidden: 'لم يعد الوصول إلى هذا السجل المصدر متاحًا لك.',
    date: 'تاريخ التسجيل (UTC)', institution: 'المؤسسة المصدر', modality: 'نوع التصوير', format: 'تنسيق المصدر',
    measure: 'القياس', value: 'القيمة المسجلة', unit: 'الوحدة', reference: 'النطاق المرجعي المسجل',
    unknown: 'غير مسجل', lower:'الحد الأدنى', upper:'الحد الأعلى',
  },
} as const;

type View = { key:string; kind:'loading'|'error'|'forbidden' } | { key:string; kind:'ready'; record:DashboardRecord };

export function DashboardRecordDetail({ recordId, patientId, onClose, onForbidden }: {
  recordId: string; patientId?: string; onClose: () => void; onForbidden?: () => void;
}) {
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const c = strings[lang];
  const key = (patientId ?? '') + ':' + recordId;
  const [view,setView] = useState<View>({ key, kind: 'loading' });
  const [retry,setRetry] = useState(0);
  const forbiddenRef = useRef(onForbidden);
  forbiddenRef.current = onForbidden;

  useEffect(() => {
    const pending = new AbortController();
    setView({ key, kind:'loading' });
    void getDashboardRecord(recordId,patientId,pending.signal).then(result => {
      if (!pending.signal.aborted) {
        if (!result.record || result.record.id !== recordId || !Array.isArray(result.record.values)) {
          setView({ key, kind: 'error' });
        } else setView({ key, kind: 'ready', record: result.record });
      }
    }).catch(error => {
      if (pending.signal.aborted) return;
      if (error instanceof ApiError && error.status === 403) {
        setView({ key, kind:'forbidden' });
        forbiddenRef.current?.();
      } else setView({ key, kind:'error' });
    });
    return () => pending.abort();
  }, [key,recordId,patientId,retry]);

  const visible = view.key === key ? view : { key, kind: 'loading' as const };
  const record = visible.kind === 'ready' ? visible.record : null;
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 8 });
  const valueLabel = (value: number | null | undefined) => typeof value === 'number' ? number.format(value) : c.unknown;
  const when = record ? new Date(record.date) : null;
  const date = when && Number.isFinite(when.getTime()) ? new Intl.DateTimeFormat(lang,{dateStyle:'medium',timeZone:'UTC'}).format(when) : c.unknown;
  return <AdminDialog title={c.title} onClose={onClose}>
    {visible.kind === 'loading' && <p role="status" aria-busy="true">{c.loading}</p>}
    {visible.kind === 'error' && <AdminProblem message={c.failure} onRetry={() => setRetry(value => value + 1)} />}
    {visible.kind === 'forbidden' && <AdminProblem message={c.forbidden} />}
    {record && <div className="care-record-detail">
      <h3 dir="auto">{record.title || c.title}</h3>
      <dl>
        <dt>{c.date}</dt><dd>{date}</dd><dt>{c.institution}</dt><dd dir="auto">{record.institution || c.unknown}</dd>
        {record.modality && <><dt>{c.modality}</dt><dd dir="auto">{record.modality}</dd></>}
        {record.sourceFormat && <><dt>{c.format}</dt><dd dir="auto">{record.sourceFormat}</dd></>}
      </dl>
      {record.summary && <p dir="auto">{record.summary}</p>}
      {!!record.values.length && <table role="table" aria-label={c.measure}>
        <thead role="rowgroup"><tr role="row">{[c.measure,c.value,c.unit,c.reference].map(heading=>
          <th key={heading} role="columnheader" scope="col">{heading}</th>)}</tr></thead>
        <tbody role="rowgroup">{record.values.map((value,index) => <tr role="row" key={index}>
          <th role="rowheader" scope="row"><bdi>{value.name}</bdi></th>
          <td role="cell" data-label={c.value}>{valueLabel(value.value)}</td>
          <td role="cell" data-label={c.unit}><bdi>{value.unit || c.unknown}</bdi></td>
          <td role="cell" data-label={c.reference}>{value.referenceLow == null && value.referenceHigh == null ? c.unknown
            : value.referenceHigh == null ? c.lower + ': ' + valueLabel(value.referenceLow)
            : value.referenceLow == null ? c.upper + ': ' + valueLabel(value.referenceHigh)
            : valueLabel(value.referenceLow) + ' – ' + valueLabel(value.referenceHigh)}</td>
        </tr>)}</tbody>
      </table>}
      {recordClarificationTypes.includes(record.type) && <RecordClarifications recordId={record.id}/>}
    </div>}
  </AdminDialog>;
}
