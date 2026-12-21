import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PharmacyAction } from './PharmacyOrderCard';
import { Field, Modal } from './ui';

export function PharmacyOrderDialog({ action, busy, online, onConfirm, onClose }: {
  action: PharmacyAction;
  busy: boolean;
  online: boolean;
  onConfirm: (reason?: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [reason, setReason] = useState('');
  const cancel = action === 'cancel';
  const disabled = !online || busy || (cancel && reason.trim().length < 3);
  return <Modal title={t(cancel ? 'pharmacyStaff.cancelOrder' : 'pharmacyStaff.advanceTitle')}
    onClose={() => { if (!busy) onClose(); }} footer={<>
      <button type="button" className="btn outline" onClick={onClose} disabled={busy}>{t('pharmacyStaff.keepOrder')}</button>
      <button type="submit" form={id} className={cancel ? 'btn danger' : 'btn primary'}
        disabled={disabled} aria-busy={busy}>{t(cancel ? 'pharmacyStaff.confirmCancel' : 'pharmacyStaff.confirmAdvance')}</button>
    </>}>
    <form id={id} onSubmit={event => { event.preventDefault(); if (!disabled) onConfirm(cancel ? reason.trim() : undefined); }}>
      <p>{t(cancel ? 'pharmacyStaff.cancelExplanation' : 'pharmacyStaff.advanceExplanation')}</p>
      {cancel && <Field label={t('pharmacyStaff.cancellationReason')} hint={t('pharmacyStaff.reasonHint')}>
        <textarea className="input" dir="auto" value={reason} minLength={3} maxLength={240} rows={3}
          required disabled={busy} onChange={event => setReason(event.target.value)}/>
      </Field>}
    </form>
  </Modal>;
}
