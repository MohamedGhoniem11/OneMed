import { realpathSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

export const careActors = Object.freeze({
  measured: {
    uid: 'pw_care_measured', name: 'Synthetic Care Reader', role: 'patient',
    email: 'browser.care.reader@example.com', password: 'Local!Browser-Care-Reader',
  },
  unconsented: {
    uid: 'pw_care_ungranted', name: 'Synthetic Care Unshared', role: 'patient',
    email: 'browser.care.unshared@example.com', password: 'Local!Browser-Care-Unshared',
  },
});
// These recipients never share measured series with another project or spec.
export const releaseLabActors = Object.freeze(Object.fromEntries(
  ['desktop', 'tablet', 'mobile'].map(device => [device, Object.freeze({
    uid: 'pw_release_lab_' + device, name: 'Synthetic Release Lab ' + device, role: 'patient',
    email: 'browser.release.lab.' + device + '@example.com', password: 'Local!Release-Lab-' + device,
  })]),
));
export const releaseLabFacts = Object.freeze({
  initialTitle: 'Synthetic release baseline lab', title: 'Synthetic release uploaded lab',
  laboratory: 'inst_alexandria_lab', clinician: 'user_doctor_1', name: 'HbA1c', unit: '%',
  initialValue: 8, extractedValue: 5.4, verifiedValue: 6.4, low: 4, high: 7,
});

export const careTrendFacts = Object.freeze([
  { days: 405, value: 3 }, { days: 150, value: 4 }, { days: 45, value: 5 },
  { days: 25, value: 6 }, { days: 15, value: 7 }, { days: 5, value: 8 },
]);
export const careRange = Object.freeze({ low: 4, high: 7 });
export const careAlternate = Object.freeze({ days: 17, value: 52, unit: 'mmol/mol' });
export const careOmittedTitle = 'Synthetic archived result must stay hidden';
export const careLiveRecordTitle = 'Synthetic care trend reading 6';
export const careInstitutions = ['inst_alexandria_main', 'demo8_hospital_cairo'];
export const careInstitutionNames = ['Alexandria', 'Cairo'];
export const careClinicianId = 'user_doctor_1';
const DAY = 86_400_000;

async function seedCareJourney() {
  const root = realpathSync(tmpdir());
  const target = realpathSync(process.env.LOCAL_DATA_DIR || '.');
  if (process.env.PERSISTENCE !== 'local' || process.env.AUTH_PROVIDER !== 'local' ||
      process.env.NODE_ENV !== 'development' || dirname(target) !== root ||
      !basename(target).startsWith('onemed-playwright-')) {
    throw new Error('Care browser fixtures require the isolated development Playwright store');
  }
  const { getStore } = await import('../../src/store/index.js');
  const { getIdp } = await import('../../src/auth/index.js');
  const store = getStore();
  const idp = getIdp();
  const anchor = new Date();
  anchor.setUTCHours(12, 0, 0, 0);
  const byDays = (days) => new Date(anchor.getTime() - days * DAY).toISOString();
  const targetActor = careActors.measured;

  for (const subject of [...Object.values(careActors), ...Object.values(releaseLabActors)]) {
    if (await store.get('users', subject.uid) || await idp.getUserByEmail(subject.email)) {
      throw new Error('Care browser fixture identity already exists');
    }
    await idp.createUser({ uid: subject.uid, displayName: subject.name, email: subject.email, password: subject.password });
    await idp.setCustomUserClaims(subject.uid, { role: 'patient' });
    await store.set('users', subject.uid, {
      uid: subject.uid, name: subject.name, email: subject.email, role: 'patient',
      status: 'active', emailVerified: true, createdAt: byDays(420),
    });
    await store.set('patients', subject.uid, {
      uid: subject.uid, name: subject.name, dateOfBirth: '1992-01-02', gender: 'unknown',
      bloodGroup: 'A+', createdAt: byDays(420),
      allergies: subject.uid === targetActor.uid ? [{ name: 'Synthetic flagged allergy', severity: 'critical' }] : [],
      chronicDiseases: subject.uid === targetActor.uid ? [{ name: 'Synthetic monitored condition', status: 'monitor' }] : [],
    });
  }

  // The separate browser-unconsented control never receives a grant.
  await store.set('consents', 'pw_care_measured_consent', {
    patientId: targetActor.uid, granteeId: careClinicianId, granteeType: 'doctor',
    scope: ['demographics', 'records', 'prescriptions'], status: 'active',
    purpose: 'Synthetic care analytics fixture', grantedAt: byDays(7), expiresAt: byDays(-3),
  });

  async function record(id, patientId, days, type, title, data, extra = {}) {
    const date = byDays(days);
    await store.set('records', id, {
      patientId, type, title, data, institutionId: careInstitutions[0],
      observedAt: date, createdAt: date, updatedAt: date, publishedAt: date,
      lifecycle: 'accessible', reviewed: true, status: 'normal', ...extra,
    });
  }

  for (const subject of Object.values(releaseLabActors)) {
    for (const [granteeType, granteeId] of [
      ['institution', releaseLabFacts.laboratory], ['doctor', releaseLabFacts.clinician],
    ]) {
      await store.set('consents', subject.uid + '_' + granteeType, {
        patientId: subject.uid, granteeId, granteeType,
        scope: granteeType === 'doctor' ? ['demographics', 'records'] : ['records'],
        status: 'active', purpose: 'Synthetic isolated laboratory release fixture',
        grantedAt: byDays(7), expiresAt: byDays(-3),
      });
    }
    await record(subject.uid + '_baseline', subject.uid, 9, 'lab', releaseLabFacts.initialTitle,
      { values: [{ name: releaseLabFacts.name, value: releaseLabFacts.initialValue, unit: releaseLabFacts.unit,
        referenceLow: releaseLabFacts.low, referenceHigh: releaseLabFacts.high }] },
      { institutionId: releaseLabFacts.laboratory });
  }

  for (const [i, point] of careTrendFacts.entries()) {
    await record('pw_care_reading_' + i, targetActor.uid, point.days, 'lab', 'Synthetic care trend reading ' + (i + 1),
      { values: [{ name: 'HbA1c', value: point.value, unit: '%', referenceLow: careRange.low, referenceHigh: careRange.high }] },
      { institutionId: careInstitutions[i % careInstitutions.length] });
  }
  await record('pw_care_alt_unit', targetActor.uid, careAlternate.days, 'lab', 'Synthetic separate-unit comparison',
    { values: [{ name: 'HbA1c', value: careAlternate.value, unit: careAlternate.unit }] },
    { institutionId: careInstitutions[1] });
  await record('pw_care_archived', targetActor.uid, 10, 'lab', careOmittedTitle,
    { values: [{ name: 'HbA1c', value: 99, unit: '%', referenceLow: careRange.low, referenceHigh: careRange.high }] },
    { lifecycle: 'archived' });
  await record('pw_care_ungranted_data', careActors.unconsented.uid, 5, 'lab', 'Synthetic unmatched care control',
    { values: [{ name: 'HbA1c', value: 77, unit: '%', referenceLow: careRange.low, referenceHigh: careRange.high }] });

  await record('pw_care_blood_pressure', targetActor.uid, 40, 'vital', 'Synthetic paired pressure reading',
    { values: [
      { name: 'Systolic', value: 118, unit: 'mmHg', referenceLow: 90, referenceHigh: 120 },
      { name: 'Diastolic', value: 75, unit: 'mmHg', referenceLow: 60, referenceHigh: 80 },
    ] });
  await record('pw_care_previous_pressure', targetActor.uid, 60, 'vital', 'Synthetic older pressure reading',
    { values: [
      { name: 'Systolic', value: 132, unit: 'mmHg' },
      { name: 'Diastolic', value: 78, unit: 'mmHg' },
    ] });
  await record('pw_care_visit', targetActor.uid, 11, 'visit', 'Synthetic care visit', { department: 'General practice' });
  await record('pw_care_image', targetActor.uid, 12, 'imaging', 'Synthetic care imaging', {}, { modality: 'MRI' });

  for (const [index, days] of [10, 80].entries()) {
    const date = byDays(days);
    const medication = 'Synthetic medication ' + (index + 1);
    await store.set('medicationCourses', 'pw_care_course_' + index, {
      patientId: targetActor.uid, documented: true, name: medication, dose: 'Fixture amount',
      startDate: date.slice(0, 10), endDate: byDays(days - 30).slice(0, 10),
      status: index === 0 ? 'active' : 'past',
    });
    await store.set('prescriptions', 'pw_care_medication_' + index, {
      patientId: targetActor.uid, doctorId: careClinicianId, doctorName: 'Dr. Karim Hassan',
      institutionId: careInstitutions[0], status: 'confirmed', extractionStatus: 'confirmed',
      date, confirmedAt: date, createdAt: date, updatedAt: date, source: 'manual',
      items: [{ name: medication, dosage: 'Fixture amount', frequency: 'Fixture schedule', duration: '30 days',
        startDate: date, endDate: byDays(days - 30) }],
    });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await seedCareJourney();
}
