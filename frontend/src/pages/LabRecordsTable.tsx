import { Archive, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { MedicalRecord } from '../types';
import { Badge, DataTable, Empty, StatusBadge } from '../components/ui';
import { clinicalCopy } from './clinical/clinical-source-copy';

type Props = {
  records: MedicalRecord[];
  archived?: boolean;
  patientName: (id: string) => string;
  onAction: (record: MedicalRecord) => void;
  onOpen?: (record: MedicalRecord) => void;
};

export function LabRecordsTable({records, archived = false, patientName, onAction, onOpen}: Props) {
  const {t, i18n} = useTranslation();
  const date = new Intl.DateTimeFormat(i18n.language || 'en', {dateStyle:'medium'});
  const number = new Intl.NumberFormat(i18n.language || 'en');
  const caption = archived ? t('archived', {defaultValue:'Archived'}) : t('records');
  const action = archived ? t('restore', {defaultValue:'Restore'}) : t('archive', {defaultValue:'Archive'});
  const ActionIcon = archived ? RotateCcw : Archive;
  const labels = {
    date:t('date'), patient:t('patient'), name:t('name'), value:t('value'), confidence:t('confidenceLabel'), status:t('status'), action:t('action'),
  };

  if (!records.length) return <Empty message={archived ? t('noneRecorded') : undefined}/>;
  return <DataTable caption={caption} responsive="stack" className="lab-records-table">
    <thead role="rowgroup"><tr role="row">
      {[labels.date, labels.patient, labels.name, ...(!archived ? [labels.value, labels.confidence] : []), labels.status, labels.action]
        .map(label => <th key={label} scope="col" role="columnheader">{label}</th>)}
    </tr></thead>
    <tbody role="rowgroup">{records.map(record => {
      const when = record.date ? new Date(record.date) : undefined;
      return <tr key={record.id} role="row">
        <td role="cell" data-label={labels.date}>{when && Number.isFinite(when.valueOf())
          ? <time dateTime={record.date}>{date.format(when)}</time> : t('notRecorded')}</td>
        <td role="cell" data-label={labels.patient}><bdi>{patientName(record.patientId)}</bdi></td>
        <td role="cell" data-label={labels.name}>
          <div className="lab-record-description">
            <strong dir="auto">{record.title}</strong>
            {record.summary && <small dir="auto">{record.summary}</small>}
          </div>
        </td>
        {!archived && <>
          <td role="cell" data-label={labels.value}>
            {record.values?.length ? <ul className="lab-record-values">{record.values.slice(0,3).map((value, index) =>
              <li key={index}><bdi>{value.name} {value.value}{value.unit ? ' ' + value.unit : ''}</bdi></li>)}</ul> : t('notRecorded')}
          </td>
          <td role="cell" data-label={labels.confidence}>
            {record.confidence != null ? <bdi>{number.format(record.confidence)}%</bdi> : t('notRecorded')}
          </td>
        </>}
        <td role="cell" data-label={labels.status}>{archived ? <Badge tone="gray">{caption}</Badge> :
          <StatusBadge status={record.status}/>}</td>
        <td role="cell" data-label={labels.action}>
          <div className="lab-record-actions">
            <button type="button" className="btn outline" onClick={()=>onAction(record)}>
              <ActionIcon size={16} aria-hidden="true"/>{action}</button>
            {!archived && onOpen && <button type="button" className="btn outline" onClick={()=>onOpen(record)}>{clinicalCopy(i18n.language).openRecord}</button>}
          </div>
        </td>
      </tr>;
    })}</tbody>
  </DataTable>;
}
