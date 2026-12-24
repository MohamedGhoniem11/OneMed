import React, { Suspense, lazy, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, Link, useParams } from 'react-router-dom';
import './pages/admin/account-entry';
import './i18n';
import { useTranslation } from 'react-i18next';
import './index.css';
import { DoctorLandingGate } from './auth/DoctorLandingGate';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { ToastProvider } from './components/ui';
import { logout } from './api/client';
import { roleHome } from './components/nav';
import { AppShell } from './components/AppShell';
import { DevelopmentNotice } from './components/DevelopmentNotice';
import type { Role } from './types';

// Route-level code splitting: heavy chart, QR and translation code loads only
// for the pages that need it instead of shipping in the initial bundle.
const Landing = lazy(() => import('./pages/public').then((m) => ({ default: m.Landing })));
const Register = lazy(() => import('./pages/public').then((m) => ({ default: m.Register })));
const Login = lazy(() => import('./pages/public').then((m) => ({ default: m.Login })));
const EmergencyPage = lazy(() => import('./pages/EmergencyPage').then((m) => ({ default: m.EmergencyPage })));
const FulfillmentPage = lazy(() => import('./pages/public').then((m) => ({ default: m.FulfillmentPage })));
const ConsentQrPage = lazy(() => import('./pages/consent-qr').then((m) => ({ default: m.ConsentQrPage })));
const PrivacyPage = lazy(() => import('./pages/legal').then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import('./pages/legal').then((m) => ({ default: m.TermsPage })));
const NotFoundPage = lazy(() => import('./pages/public-ui/NotFoundPage').then(m => ({ default: m.NotFoundPage })));
const PatientDashboard = lazy(() => import('./pages/patient').then((m) => ({ default: m.PatientDashboard })));
const PatientRecords = lazy(() => import('./pages/patient').then((m) => ({ default: m.PatientRecords })));
const PatientAnalytics = lazy(() => import('./pages/dashboards/patient').then((m) => ({ default: m.PatientAnalyticsPage })));
const PatientPrescriptions = lazy(() => import('./pages/PatientPrescriptions').then((m) => ({ default: m.PatientPrescriptions })));
const PharmacyChooser = lazy(() => import('./pages/PharmacyChooser').then((m) => ({ default: m.PharmacyChooser })));
const PatientConsents = lazy(() => import('./pages/patient').then((m) => ({ default: m.PatientConsents })));
const PatientEmergencyConfig = lazy(() => import('./pages/emergency-studio/PatientEmergencyStudio').then((m) => ({ default: m.PatientEmergencyStudio })));
const PatientMessages = lazy(() => import('./pages/patient').then((m) => ({ default: m.PatientMessages })));
const PatientNotifications = lazy(() => import('./pages/patient').then((m) => ({ default: m.PatientNotifications })));
const PatientSettings = lazy(() => import('./pages/patient').then((m) => ({ default: m.PatientSettings })));
const DoctorDashboard = lazy(() => import('./pages/doctor').then((m) => ({ default: m.DoctorDashboard })));
const DoctorPatients = lazy(() => import('./pages/doctor').then((m) => ({ default: m.DoctorPatients })));
const PatientViewer = lazy(() => import('./pages/doctor').then((m) => ({ default: m.PatientViewer })));
const DoctorPrescriptions = lazy(() => import('./pages/doctor').then((m) => ({ default: m.DoctorPrescriptions })));
const DoctorQrTools = lazy(() => import('./pages/doctor').then((m) => ({ default: m.DoctorQrTools })));
const DoctorMessages = lazy(() => import('./pages/doctor').then((m) => ({ default: m.DoctorMessages })));
const DoctorReports = lazy(() => import('./pages/doctor').then((m) => ({ default: m.DoctorReports })));
const DoctorSettings = lazy(() => import('./pages/doctor').then((m) => ({ default: m.DoctorSettings })));
const DoctorAnalytics = lazy(() => import('./pages/dashboards/doctor').then((m) => ({ default: m.DoctorAnalyticsPage })));
const LabPortal = lazy(() => import('./pages/staff').then((m) => ({ default: m.LabPortal })));
const PharmacyPortal = lazy(() => import('./pages/staff').then((m) => ({ default: m.PharmacyPortal })));
const PharmacyMessages = lazy(() => import('./pages/messages').then((m) => ({ default: m.Messages })));
const PharmacyProfile = lazy(() => import('./pages/staff').then((m) => ({ default: m.PharmacyProfile })));
const HospitalOverviewPage = lazy(() => import('./pages/admin/dashboards').then((m) => ({ default: m.HospitalOverviewPage })));
const HospitalDoctorsPage = lazy(() => import('./pages/admin/hospital-care').then((m) => ({ default: m.HospitalDoctorsPage })));
const HospitalPatientsPage = lazy(() => import('./pages/admin/hospital-care').then((m) => ({ default: m.HospitalPatientsPage })));
const HospitalDepartmentsPage = lazy(() => import('./pages/admin/hospital-operations').then((m) => ({ default: m.HospitalDepartmentsPage })));
const HospitalStaffPage = lazy(() => import('./pages/admin/hospital-operations').then((m) => ({ default: m.HospitalStaffPage })));
const HospitalAuditPage = lazy(() => import('./pages/admin/hospital-operations').then((m) => ({ default: m.HospitalAuditPage })));
const HospitalProfilePage = lazy(() => import('./pages/admin/hospital-operations').then((m) => ({ default: m.HospitalProfilePage })));
const PlatformOverviewPage = lazy(() => import('./pages/admin/dashboards').then((m) => ({ default: m.PlatformOverviewPage })));
const PlatformOrganizationsPage = lazy(() => import('./pages/admin/platform-orgs').then((m) => ({ default: m.PlatformOrganizationsPage })));
const PlatformUsersPage = lazy(() => import('./pages/admin/platform-ops').then((m) => ({ default: m.PlatformUsersPage })));
const PlatformAuditPage = lazy(() => import('./pages/admin/platform-ops').then((m) => ({ default: m.PlatformAuditPage })));
const PlatformIntegrationsPage = lazy(() => import('./pages/admin/platform-ops').then((m) => ({ default: m.PlatformIntegrationsPage })));
const AccountSecuritySettings = lazy(() => import('./auth/AccountSecuritySettings'));
const RecoveryRequestPage = lazy(() => import('./pages/admin/RecoveryRequestPage').then(m => ({default:m.RecoveryRequestPage})));
const AccountCredentialPage = lazy(() => import('./pages/admin/AccountCredentialPage').then(m => ({ default: m.AccountCredentialPage })));

function NoAccess({ missing = false }: { missing?: boolean }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const back = session ? roleHome[session.user.role] || '/app' : '/login';
  return <main className="auth-wrap">
    <section className="card" aria-labelledby="route-warning">
      <h1 id="route-warning">{t(missing ? 'adminMissingPage' : 'adminNotAllowed')}</h1>
      {!missing && <p>{t('adminRoleMismatch')}</p>}
      <Link className="btn primary" to={back}>{t('adminBackHome')}</Link>
    </section>
  </main>;
}

function Guard({ roles, children }: { roles?: Role[]; children: React.ReactNode }) {
  const { session } = useAuth();
  if (!session) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(session.user.role)) return <NoAccess />;
  return <>{children}</>;
}
/** Authenticated surface: guard first, then the role-aware shell. */
function Protected({ roles, children }: { roles?: Role[]; children: React.ReactNode }) {
  return <Guard roles={roles}><AppShell>{children}</AppShell></Guard>;
}
function AppRedirect() {
  const { session } = useAuth();
  const map: Record<Role,string> = { patient:'/app/patient', doctor:'/app/doctor', lab_staff:'/app/lab', pharmacy:'/app/pharmacy', hospital_admin:'/app/hospital', admin:'/app/admin' };
  // A stale/unknown role must never produce an undefined Navigate target.
  const target = session ? (map[session.user.role] || '/login') : '/login';
  useEffect(() => {
    // Clear a stale session so it cannot bounce between /app and /login.
    if (session && !map[session.user.role]) void logout();
  }, [session]);
  return <Navigate to={target} replace/>;
}
function ConsentQrRoute() { const { token='' } = useParams(); return <ConsentQrPage token={token}/>; }

function RouteFallback() {
  const { t } = useTranslation();
  return <div className="auth-wrap"><div className="card" role="status" aria-busy="true"><p>{t('loading')}</p></div></div>;
}

function Root() {
  const { session } = useAuth();
  return <Suspense fallback={<RouteFallback/>}><Routes>
    {/* Public surfaces: intentionally OUTSIDE AppShell, so a logged-in bystander
        never sees the authenticated navigation on an emergency page. */}
    <Route path="/" element={session ? <Navigate to="/app" replace/> : <Landing/>}/>
    <Route path="/login" element={<Login/>}/>
    <Route path="/request-account-recovery" element={<RecoveryRequestPage/>}/>
    <Route path="/register" element={<Register/>}/>
    <Route path="/accept-invite" element={<AccountCredentialPage key="invite" kind="invite"/>}/>
    <Route path="/reset-password" element={<AccountCredentialPage key="reset" kind="reset"/>}/>
    <Route path="/reset-pin" element={<AccountCredentialPage key="pin" kind="pin"/>}/>
    <Route path="/privacy" element={<PrivacyPage/>}/>
    <Route path="/terms" element={<TermsPage/>}/>
    <Route path="/emergency/:token" element={<EmergencyPage/>}/>
    <Route path="/nfc/:token" element={<EmergencyPage/>}/>
    <Route path="/f/:token" element={<Navigate to="/prescription-link-retired" replace/>}/>
    <Route path="/prescription-link-retired" element={<FulfillmentPage/>}/>
    <Route path="/qr/:token" element={<ConsentQrRoute/>}/>

    <Route path="/app" element={<Protected><AppRedirect/></Protected>}/>
    <Route path="/app/notifications" element={<Protected><PatientNotifications/></Protected>}/>
    <Route path="/app/settings" element={<Protected><AccountSecuritySettings standalone/></Protected>}/>

    <Route path="/app/patient" element={<Protected roles={['patient']}><PatientDashboard/></Protected>}/>
    <Route path="/app/patient/records" element={<Protected roles={['patient']}><PatientRecords/></Protected>}/>
    <Route path="/app/patient/analytics" element={<Protected roles={['patient']}><PatientAnalytics/></Protected>}/>
    <Route path="/app/patient/prescriptions" element={<Protected roles={['patient']}><PatientPrescriptions/></Protected>}/>
    <Route path="/app/patient/prescriptions/:prescriptionId/pharmacies" element={<Protected roles={['patient']}><PharmacyChooser/></Protected>}/>
    <Route path="/app/patient/consents" element={<Protected roles={['patient']}><PatientConsents/></Protected>}/>
    <Route path="/app/patient/emergency" element={<Protected roles={['patient']}><PatientEmergencyConfig/></Protected>}/>
    <Route path="/app/patient/messages" element={<Protected roles={['patient']}><PatientMessages/></Protected>}/>
    <Route path="/app/patient/notifications" element={<Protected roles={['patient']}><PatientNotifications/></Protected>}/>
    <Route path="/app/patient/settings" element={<Protected roles={['patient']}><PatientSettings/><AccountSecuritySettings/></Protected>}/>

    <Route path="/app/doctor" element={<Protected roles={['doctor']}><DoctorLandingGate><DoctorDashboard/></DoctorLandingGate></Protected>}/>
    <Route path="/app/doctor/patients" element={<Protected roles={['doctor']}><DoctorPatients/></Protected>}/>
    <Route path="/app/doctor/patients/:id" element={<Protected roles={['doctor']}><PatientViewer/></Protected>}/>
    <Route path="/app/doctor/prescriptions" element={<Protected roles={['doctor']}><DoctorPrescriptions/></Protected>}/>
    <Route path="/app/doctor/qr" element={<Protected roles={['doctor']}><DoctorQrTools/></Protected>}/>
    <Route path="/app/doctor/messages" element={<Protected roles={['doctor']}><DoctorMessages/></Protected>}/>
    <Route path="/app/doctor/reports" element={<Protected roles={['doctor']}><DoctorReports/></Protected>}/>
    <Route path="/app/doctor/analytics" element={<Protected roles={['doctor']}><DoctorLandingGate><DoctorAnalytics/></DoctorLandingGate></Protected>}/>
    <Route path="/app/doctor/settings" element={<Protected roles={['doctor']}><DoctorSettings/><AccountSecuritySettings/></Protected>}/>

    <Route path="/app/lab" element={<Protected roles={['lab_staff']}><LabPortal key="ingestion"/></Protected>}/>
    <Route path="/app/lab/history" element={<Protected roles={['lab_staff']}><LabPortal key="records" initialTab="records"/></Protected>}/>

    <Route path="/app/pharmacy" element={<Protected roles={['pharmacy']}><PharmacyPortal/></Protected>}/>
    <Route path="/app/pharmacy/profile" element={<Protected roles={['pharmacy']}><PharmacyProfile/><AccountSecuritySettings/></Protected>}/>
    <Route path="/app/pharmacy/messages" element={<Protected roles={['pharmacy']}><PharmacyMessages/></Protected>}/>

    <Route path="/app/hospital" element={<Protected roles={['hospital_admin']}><HospitalOverviewPage/></Protected>}/>
    <Route path="/app/hospital/doctors" element={<Protected roles={['hospital_admin']}><HospitalDoctorsPage/></Protected>}/>
    <Route path="/app/hospital/patients" element={<Protected roles={['hospital_admin']}><HospitalPatientsPage/></Protected>}/>
    <Route path="/app/hospital/departments" element={<Protected roles={['hospital_admin']}><HospitalDepartmentsPage/></Protected>}/>
    <Route path="/app/hospital/staff" element={<Protected roles={['hospital_admin']}><HospitalStaffPage/></Protected>}/>
    <Route path="/app/hospital/audit" element={<Protected roles={['hospital_admin']}><HospitalAuditPage/></Protected>}/>
    <Route path="/app/hospital/settings" element={<Protected roles={['hospital_admin']}><HospitalProfilePage/><AccountSecuritySettings/></Protected>}/>
    <Route path="/app/admin" element={<Protected roles={['admin']}><PlatformOverviewPage/></Protected>}/>
    <Route path="/app/admin/organizations" element={<Protected roles={['admin']}><PlatformOrganizationsPage/></Protected>}/>
    <Route path="/app/admin/users" element={<Protected roles={['admin']}><PlatformUsersPage/></Protected>}/>
    <Route path="/app/admin/audit" element={<Protected roles={['admin']}><PlatformAuditPage/></Protected>}/>
    <Route path="/app/admin/integrations" element={<Protected roles={['admin']}><PlatformIntegrationsPage/></Protected>}/>
    <Route path="/app/hospital/connections" element={<Guard roles={['hospital_admin']}><Navigate to="/app/hospital/settings" replace/></Guard>}/>
    <Route path="/app/hospital/analytics" element={<Guard roles={['hospital_admin']}><Navigate to="/app/hospital" replace/></Guard>}/>
    <Route path="/app/admin/institutions" element={<Guard roles={['admin']}><Navigate to="/app/admin/organizations?type=hospital" replace/></Guard>}/>
    <Route path="/app/admin/pharmacies" element={<Guard roles={['admin']}><Navigate to="/app/admin/organizations?type=pharmacy" replace/></Guard>}/>
    <Route path="/app/admin/population" element={<Guard roles={['admin']}><Navigate to="/app/admin" replace/></Guard>}/>
    <Route path="/app/admin/reports" element={<Guard roles={['admin']}><Navigate to="/app/admin" replace/></Guard>}/>
    <Route path="/app/hospital/*" element={<Guard roles={['hospital_admin']}><NoAccess missing/></Guard>}/>
    <Route path="/app/admin/*" element={<Guard roles={['admin']}><NoAccess missing/></Guard>}/>

    <Route path="*" element={<NotFoundPage/>}/>
  </Routes></Suspense>;
}
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><BrowserRouter><AuthProvider><ToastProvider><DevelopmentNotice/><Root/></ToastProvider></AuthProvider></BrowserRouter></React.StrictMode>,
);

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
