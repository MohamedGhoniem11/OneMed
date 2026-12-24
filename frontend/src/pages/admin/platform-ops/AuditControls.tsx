import { useId, type FormEvent } from 'react';
import { Field } from '../../../components/ui';
import { ACCOUNT_ROLES, AUDIT_ACTION_OPTIONS, SECURITY_CLASSES, type AuditFilters } from './api';
import { useOpsCopy } from './copy';

const ARABIC_ACTIONS: Record<string, string> = {
  authenticator_policy_changed: 'تغيير سياسة المصادقة متعددة العوامل',
  login_pin_enabled:'تفعيل الرمز السري لتسجيل الدخول', login_pin_changed:'تغيير الرمز السري لتسجيل الدخول',
  login_pin_disabled:'إيقاف الرمز السري لتسجيل الدخول', staff_passkey_enrolled:'تسجيل مفتاح مرور للموظف',
  login_success:'تسجيل دخول ناجح', login_failed:'فشل تسجيل الدخول', logout:'تسجيل الخروج', mfa_enabled:'تفعيل التحقق متعدد العوامل',
  user_activated:'تفعيل الحساب', user_deactivated:'تعطيل الحساب', user_role_changed:'تغيير دور المستخدم',
  organization_created:'إنشاء الجهة', organization_status_changed:'تغيير حالة الجهة',
  organization_permissions_updated:'تعديل صلاحيات الجهة', organization_admin_assigned:'تعيين مسؤول للجهة',
  hospital_doctor_invited:'دعوة طبيب', hospital_doctor_deactivated:'تعطيل حساب طبيب',
  hospital_roster_reassigned:'إعادة الإسناد في قائمة المستشفى', password_reset_issued:'إصدار رابط إعادة ضبط كلمة المرور',
  password_reset_completed:'اكتمال إعادة ضبط كلمة المرور', account_invite_issued:'إصدار دعوة لحساب',
  account_invite_accepted:'قبول دعوة الحساب',
};
export function actionLabel(code: string, language: 'en' | 'ar') {
  if (language === 'ar') return ARABIC_ACTIONS[code] || code;
  const words = code.replace(/_/g, ' ');
  return words ? words[0].toUpperCase() + words.slice(1) : code;
}

export function AuditFiltersForm({ draft, dateError, onChange, onApply, onClear }: {
  draft: AuditFilters; dateError: boolean; onChange: (filters: AuditFilters) => void;
  onApply: (event: FormEvent<HTMLFormElement>) => void; onClear: () => void;
}) {
  const { text: w, language, roleName, categoryName } = useOpsCopy();
  const dateNote = useId();
  const dateMessage = useId();
  return <form className="admin-panel platform-ops-form" onSubmit={onApply}>
    <div className="platform-ops-filter-row platform-ops-filter-row--audit">
      <Field label={w.action}>
        <select className="input" value={draft.action} onChange={event => onChange({ ...draft, action: event.target.value })}>
          <option value="">{w.allActions}</option>
          {AUDIT_ACTION_OPTIONS.map(action => <option key={action} value={action}>{actionLabel(action, language)}</option>)}
        </select>
      </Field>
      <Field label={w.role}>
        <select className="input" value={draft.actorRole}
          onChange={event => onChange({ ...draft, actorRole: event.target.value as AuditFilters['actorRole'] })}>
          <option value="">{w.allRoles}</option>
          {([...ACCOUNT_ROLES, 'public', 'system'] as const).map(role => <option key={role} value={role}>{roleName(role)}</option>)}
        </select>
      </Field>
      <Field label={w.eventType}>
        <select className="input" value={draft.category}
          onChange={event => onChange({ ...draft, category: event.target.value as AuditFilters['category'] })}>
          <option value="">{w.allEvents}</option>
          {SECURITY_CLASSES.map(category => <option key={category} value={category}>{categoryName(category)}</option>)}
        </select>
      </Field>
      <Field label={w.firstDate}>
        <input type="date" className="input" aria-describedby={dateNote} value={draft.from} onChange={event => onChange({ ...draft, from: event.target.value })}/>
      </Field>
      <Field label={w.lastDate}>
        <input type="date" className="input" aria-invalid={dateError || undefined}
          aria-describedby={dateError ? dateNote + ' ' + dateMessage : dateNote} value={draft.until} onChange={event => onChange({ ...draft, until: event.target.value })}/>
      </Field>
    </div>
    <span className="sr-only" id={dateNote}>{w.auditFilterNote}</span>
    {dateError && <p role="alert" className="alert red" id={dateMessage}>{w.badDates}</p>}
    <div className="platform-ops-actions">
      <button type="submit" className="btn primary">{w.apply}</button>
      <button type="button" className="btn outline" onClick={onClear}>{w.clear}</button>
    </div>
  </form>;
}
