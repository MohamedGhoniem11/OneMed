import { useTranslation } from 'react-i18next';
import { Modal } from '../../components/ui';
import type { MedicalRecord } from '../../types';
import { clinicalCopy, recordClarificationTypes } from './clinical-source-copy';
import { RecordClarifications } from './RecordClarifications';

export function SourceRecordDialog({ record, onClose }: { record: MedicalRecord; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const when = new Date(record.date);
  return <Modal title={record.title || clinicalCopy(i18n.language).openRecord} onClose={onClose}
    footer={<button className="btn outline" type="button" onClick={onClose}>{t('close')}</button>}>
    <p className="muted"><bdi>{record.institution || t('notRecorded')}</bdi>{' · '}
      {Number.isFinite(when.valueOf()) ? <time dateTime={record.date}>
        {new Intl.DateTimeFormat(i18n.language || 'en', { dateStyle: 'medium', timeZone: 'UTC' }).format(when)}
      </time> : t('notRecorded')}</p>
    {record.summary && <p dir="auto">{record.summary}</p>}
    {!!record.values?.length && <ul>{record.values.map((value, index) => <li key={index}>
      <bdi>{value.name}</bdi>: <bdi>{value.value} {value.unit}</bdi>
    </li>)}</ul>}
    {recordClarificationTypes.includes(record.type) && <RecordClarifications recordId={record.id} eager/>}
  </Modal>;
}
