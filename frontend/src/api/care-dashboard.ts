import { careDashboardJson, careHistoryFile, type ClinicalSummary } from './client';

export type DashboardValue = {
  name: string; value: number; unit: string;
  referenceLow: number | null; referenceHigh: number | null;
};
export type DashboardRecord = {
  id: string; date: string; type: string; title: string; institution: string; institutionId?: string;
  modality?: string; values: DashboardValue[];
  summary?: string; sourceFormat?: string;
};
export type DashboardRecords = { records: DashboardRecord[]; complete: boolean };
export type DashboardRecipients = { patients: Array<{ id: string; name: string }>; complete?: boolean };
export type DashboardProfile = {
  adult: boolean | null;
  conditions: Array<{ name: string; status?: 'stable' | 'monitor' }>;
  allergies: Array<{ name: string; severity?: 'critical' | 'other' }>;
};
export type MedicationCourse = {
  id: string; name: string; dose?: string; startDate: string; endDate: string | null; status: 'active' | 'past';
};
export type DashboardMedications = { courses: MedicationCourse[]; undatedCount: number; complete?: boolean };

const subject = (patientId?: string) => patientId ? { patientId } : {};
export const getDashboardRecords = (patientId?: string, signal?: AbortSignal) =>
  careDashboardJson<DashboardRecords>('records', subject(patientId), signal);
export const getDashboardRecipients = (signal?: AbortSignal) =>
  careDashboardJson<DashboardRecipients>('recipients', undefined, signal);
export const getDashboardProfile = (signal?: AbortSignal) =>
  careDashboardJson<DashboardProfile>('profile', undefined, signal);
export const getDashboardMedications = (signal?: AbortSignal) =>
  careDashboardJson<DashboardMedications>('medications', undefined, signal);
export const getDashboardSummary = (patientId: string, language: 'ar' | 'en', signal?: AbortSignal) =>
  careDashboardJson<ClinicalSummary>('summary', { patientId, language }, signal);
export const getDashboardRecord = (recordId: string, patientId?: string, signal?: AbortSignal) =>
  careDashboardJson<{ record: DashboardRecord }>('record', { recordId, ...subject(patientId) }, signal);

export async function downloadDashboardHistory(format: 'pdf' | 'fhir', patientId?: string, signal?: AbortSignal): Promise<void> {
  const blob = await careHistoryFile(format, subject(patientId), signal);
  if (signal?.aborted) return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = format === 'pdf' ? 'onemed-history.pdf' : 'onemed-history.fhir.json';
  try {
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
