import { readFile } from 'node:fs/promises';
import type { Download, Page, Response } from '@playwright/test';
import { SYNTHETIC } from '../../scripts/seed.mjs';
import {
  careActors, careClinicianId, careLiveRecordTitle, careOmittedTitle, careTrendFacts,
} from './care-journey-seed.mjs';
import { expect } from './fixtures';

export const patientHome = '/app/patient';
export const doctorHome = '/app/doctor';
export const patientAnalytics = patientHome + '/analytics';
export const doctorAnalytics = doctorHome + '/analytics';

export const clinician = SYNTHETIC.users.find((user: { uid: string }) => user.uid === careClinicianId);
if (!clinician) throw new Error('Missing authorized synthetic clinician');

export function pairedSeries(days: number) {
  return careTrendFacts.filter(point => point.days <= days).map(point => point.value);
}

function actualRange(numbers: number[]) {
  return [Math.min(...numbers), Math.max(...numbers)];
}

// Independently hand-verifiable: equal spacing, 6/7/8, 20 elapsed days,
// sample SD 1, and a two-unit endpoint difference. No product helper import.
export const expectedThirtyDayStats = {
  n: 3,
  mean: (6 + 7 + 8) / 3,
  sd: Math.sqrt((1 + 0 + 1) / (3 - 1)),
  slope: (8 - 6) / 20 * (365.2425 / 12),
  change: (8 - 6) / 6 * 100,
  interval: actualRange([6, 7, 8]),
};

type ClientMessage = { text: string; location?: string };
export function observeCareBrowser(page: Page) {
  const observed: ClientMessage[] = [];
  const confirmed = new Set<string>();
  page.on('pageerror', error => observed.push({ text: error.message }));
  page.on('console', message => {
    if (message.type() === 'error') observed.push({ text: message.text(), location: message.location().url });
  });
  return {
    expectSingleFixtureFailure(response: Response, route: string) {
      expect(new URL(response.url()).pathname).toBe(route);
      expect(response.status()).toBe(503);
      confirmed.add(response.url());
    },
    errors() {
      return observed.filter(({text, location}) => !(
        location && confirmed.has(location) &&
        /^Failed to load resource: the server responded with a status of 503\b/i.test(text)
      )).map(({ text }) => text);
    },
  };
}

export async function readDownload(file: Download, expectedName: string) {
  expect(file.suggestedFilename()).toBe(expectedName);
  expect(await file.failure()).toBeNull();
  const path = await file.path();
  if (!path) throw new Error('Synthetic report download was not available');
  try {
    return await readFile(path);
  } finally {
    await file.delete();
  }
}

export async function verifyPdf(bytes: Buffer) {
  expect(bytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const job = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, disableFontFace: true, isEvalSupported: false });
  try {
    const document = await job.promise;
    const chunks: string[] = [];
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      const content = await page.getTextContent();
      chunks.push(content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' '));
      page.cleanup();
    }
    const text = chunks.join(' ').replace(/\s+/g, ' ');
    expect(text.includes(careActors.measured.name), 'PDF names the owning synthetic fixture only').toBe(true);
    expect(text.includes(careLiveRecordTitle), 'PDF contains the published fixture report').toBe(true);
    expect(text.includes('Synthetic flagged allergy') && text.includes('Synthetic monitored condition'),
      'PDF retains the recorded synthetic condition and allergy labels').toBe(true);
    expect(text.includes('[object Object]'), 'PDF never prints an unparsed structured label').toBe(false);
    expect(text.includes(careOmittedTitle), 'PDF excludes the archived fixture').toBe(false);
    expect(text.includes(careActors.unconsented.name), 'PDF excludes the unconsented comparison fixture').toBe(false);
  } finally {
    await job.destroy();
  }
}

export function verifyFhir(bytes: Buffer) {
  const bundle = JSON.parse(bytes.toString('utf8'));
  expect(bundle.resourceType).toBe('Bundle');
  expect(bundle.type).toBe('collection');
  const resources: Array<{
    resourceType: string; id: string; subject?: { reference?: string };
    name?: Array<{ text?: string; family?: string; given?: string[] }>;
    code?: { text?: string }; valueQuantity?: { value?: number; unit?: string };
  }> = bundle.entry.map((entry: { resource: unknown }) => entry.resource);
  const subjects = resources.filter(resource => resource.resourceType === 'Patient');
  expect(subjects).toHaveLength(1);
  const patient = subjects[0];
  const encodedName = JSON.stringify(patient.name);
  expect(careActors.measured.name.split(' ').every(part => encodedName.includes(part)),
    'FHIR names the owning synthetic fixture only').toBe(true);
  const readings = resources.filter(resource => resource.resourceType === 'Observation' &&
    resource.code?.text === 'HbA1c');
  expect(readings.length).toBeGreaterThanOrEqual(careTrendFacts.length);
  expect(readings.every(observation => observation.subject?.reference === 'Patient/' + patient.id),
    'Every reported HbA1c observation links to the same authorized subject').toBe(true);
  const measuredPercents = readings.filter(reading => reading.valueQuantity?.unit === '%')
    .map(reading => reading.valueQuantity?.value).sort((a, b) => Number(a) - Number(b));
  expect(measuredPercents).toEqual(careTrendFacts.map(point => point.value));
}
