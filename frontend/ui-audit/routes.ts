export type Role = 'patient' | 'doctor' | 'pharmacy' | 'lab_staff' | 'hospital_admin' | 'admin';
type PrivateRoute = { id:string; route:string; navigate?:string; settles?:RegExp };
type Portal = { role:Role; home:string; pages:PrivateRoute[] };

export const portals:Portal[] = [
  { role:'patient', home:'/app/patient', pages:[
    { id:'overview', route:'/app/patient' },
    { id:'records', route:'/app/patient/records' },
    { id:'analytics', route:'/app/patient/analytics' },
    { id:'prescriptions', route:'/app/patient/prescriptions' },
    { id:'prescription-pharmacies', route:'/app/patient/prescriptions/:prescriptionId/pharmacies',
      navigate:'/app/patient/prescriptions/rx_demo_unassigned/pharmacies' },
    { id:'consents', route:'/app/patient/consents' },
    { id:'emergency-studio', route:'/app/patient/emergency' },
    { id:'messages', route:'/app/patient/messages' },
    { id:'notifications', route:'/app/patient/notifications' },
    { id:'settings', route:'/app/patient/settings' },
  ] },
  { role:'doctor', home:'/app/doctor', pages:[
    { id:'overview', route:'/app/doctor' },
    { id:'patients', route:'/app/doctor/patients' },
    { id:'patient-viewer', route:'/app/doctor/patients/:id',
      navigate:'/app/doctor/patients/user_patient_1' },
    { id:'prescriptions', route:'/app/doctor/prescriptions' },
    { id:'qr-tools', route:'/app/doctor/qr' },
    { id:'messages', route:'/app/doctor/messages' },
    { id:'reports', route:'/app/doctor/reports' },
    { id:'analytics', route:'/app/doctor/analytics' },
    { id:'settings', route:'/app/doctor/settings' },
  ] },
  { role:'pharmacy', home:'/app/pharmacy', pages:[
    { id:'inbox', route:'/app/pharmacy' },
    { id:'messages', route:'/app/pharmacy/messages' },
    { id:'profile', route:'/app/pharmacy/profile' },
  ] },
  { role:'lab_staff', home:'/app/lab', pages:[
    { id:'ingestion', route:'/app/lab' },
    { id:'history', route:'/app/lab/history' },
  ] },
  { role:'hospital_admin', home:'/app/hospital', pages:[
    { id:'overview', route:'/app/hospital' },
    { id:'doctors', route:'/app/hospital/doctors' },
    { id:'patients', route:'/app/hospital/patients' },
    { id:'departments', route:'/app/hospital/departments' },
    { id:'staff', route:'/app/hospital/staff' },
    { id:'audit', route:'/app/hospital/audit' },
    { id:'settings', route:'/app/hospital/settings' },
    { id:'alias-connections', route:'/app/hospital/connections' },
    { id:'alias-analytics', route:'/app/hospital/analytics' },
    { id:'not-found', route:'/app/hospital/*', navigate:'/app/hospital/ui-audit-missing' },
  ] },
  { role:'admin', home:'/app/admin', pages:[
    { id:'overview', route:'/app/admin' },
    { id:'organizations', route:'/app/admin/organizations' },
    { id:'users', route:'/app/admin/users' },
    { id:'audit', route:'/app/admin/audit' },
    { id:'integrations', route:'/app/admin/integrations' },
    { id:'alias-institutions', route:'/app/admin/institutions' },
    { id:'alias-pharmacies', route:'/app/admin/pharmacies' },
    { id:'alias-population', route:'/app/admin/population' },
    { id:'alias-reports', route:'/app/admin/reports' },
    { id:'not-found', route:'/app/admin/*', navigate:'/app/admin/ui-audit-missing' },
  ] },
];

export const publicPages:PrivateRoute[] = [
  { id:'landing', route:'/' },
  { id:'login', route:'/login' },
  { id:'register', route:'/register' },
  { id:'invite-missing-link', route:'/accept-invite' },
  { id:'reset-missing-link', route:'/reset-password' },
  { id:'privacy', route:'/privacy' },
  { id:'terms', route:'/terms' },
  { id:'retired-prescription', route:'/prescription-link-retired' },
  { id:'alias-retired-prescription', route:'/f/:token', navigate:'/f/ui-audit-retired-no-key' },
  { id:'not-found', route:'*', navigate:'/ui-audit-missing' },
];
