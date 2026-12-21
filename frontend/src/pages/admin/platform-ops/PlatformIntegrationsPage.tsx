import { Badge, Empty, Skeleton } from '../../../components/ui';
import { AdminPage, AdminProblem } from '../shared';
import { integrationHealth, type IntegrationState } from './api';
import { useOpsCopy } from './copy';
import { useOpsRead } from './useOpsRead';
import { IntegrationPermissionPanel, ProviderPermissionGuide } from './IntegrationSetup';

const serviceNames = new Set([
  'Gemini generation', 'Gemini embeddings', 'Cloud Functions', 'Firestore', 'Firebase Auth',
  'Firebase Storage', 'Firebase Cloud Messaging', 'Firebase Phone Auth',
]);
const arabicNames: Record<string, string> = {
  'Gemini generation': 'إنشاء الردود عبر Gemini', 'Gemini embeddings': 'متجهات Gemini',
  'Cloud Functions': 'الدوال السحابية', 'Firestore': 'Firestore',
  'Firebase Auth': 'مصادقة Firebase', 'Firebase Storage': 'تخزين Firebase',
  'Firebase Cloud Messaging': 'رسائل Firebase السحابية', 'Firebase Phone Auth': 'مصادقة Firebase بالهاتف',
};
const statuses: Record<Exclude<IntegrationState, 'Declared'>, { tone: 'blue' | 'green' | 'red' | 'amber' | 'gray'; label: 'notChecked' | 'missingConfig' | 'disabledConfig' | 'working' | 'failing' }> = {
  Missing: { tone: 'amber', label: 'missingConfig' },
  Disabled: { tone: 'gray', label: 'disabledConfig' },
  Unknown: { tone: 'gray', label: 'notChecked' },
  Working: { tone: 'green', label: 'working' },
  Failing: { tone: 'red', label: 'failing' },
};

export function PlatformIntegrationsPage() {
  const { text: w, language, instant } = useOpsCopy();
  const state = useOpsRead(integrationHealth);
  const rows = state.value?.services.filter(service => serviceNames.has(service.name)) ?? [];
  return <AdminPage sheetDialogs title={w.integrationsTitle} description={language === 'ar'
    ? 'اضبط ما يُسمح به داخل ون ميد، ثم راجع ما يجب على مسؤول مشروع المزوّد إعداده.'
    : 'Manage what OneMed is allowed to do, then check what your provider administrator needs to set up.'} actions={
    <button type="button" className="btn outline" onClick={state.reload} disabled={state.loading}>{w.refresh}</button>
  }>
    <IntegrationPermissionPanel/>
    <section className="admin-panel" aria-label={w.configOnly}>
      <h2>{w.configOnly}</h2>
      <p>{w.configDetail}</p>
      {state.value && <small className="muted">{w.checked}: <bdi>{instant(state.value.generatedAt)}</bdi></small>}
    </section>
    {state.loading && <div role="status" aria-busy="true" aria-label={w.loading}><Skeleton lines={3}/></div>}
    {state.failed && <AdminProblem message={w.integrationFailure} onRetry={state.reload}/>}
    {state.value && rows.length === 0 && <Empty message={w.integrationEmpty}/>}
    {rows.length > 0 && <section className="admin-grid admin-card-list platform-integration-list" aria-label={w.integrationsTitle}>
      {rows.map(row => {
        // The current endpoint is configuration-only. Never turn a status
        // value into a live health claim without an actual live measurement.
        const raw = row.state === 'Working' || row.state === 'Failing' ? 'Unknown' : row.state;
        const badge = raw === 'Declared' ? { tone: 'blue' as const,
          text: language === 'ar' ? 'الإعدادات متوفرة، ولم تُختبَر' : 'Settings supplied · not tested' }
          : { tone: (statuses[raw] ?? statuses.Unknown).tone, text: w[(statuses[raw] ?? statuses.Unknown).label] };
        return <article className="platform-integration-row" key={row.name}>
          <h2><bdi>{language === 'ar' ? arabicNames[row.name] : row.name}</bdi></h2>
          <div><Badge tone={badge.tone}>{badge.text}</Badge></div>
        </article>;
      })}
    </section>}
    <ProviderPermissionGuide/>
  </AdminPage>;
}
