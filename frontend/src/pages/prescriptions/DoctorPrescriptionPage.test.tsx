import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prescription } from '../../types';
import { setLang } from '../../i18n';
import { DoctorPrescriptionPage } from './DoctorPrescriptionPage';

const api = vi.hoisted(() => ({
  listPrescriptions: vi.fn(), listPrescribingRecipients: vi.fn(), createManualPrescription: vi.fn(),
  extractPrescription: vi.fn(), createPrescription: vi.fn(), confirmPrescription: vi.fn(),
  getSavedPrescriptionDraft: vi.fn(), discardSavedPrescriptionDraft: vi.fn(),
}));
vi.mock('../../api/client', () => api);

const sampleMedicine = {
  name: 'Fixture medicine', dosage: 'Fixture amount', frequency: 'Fixture schedule', duration: 'Fixture course',
};
const result: Prescription = {
  id: 'synthetic-rx', status: 'confirmed', extractionStatus: 'confirmed', doctorId: 'synthetic-doctor',
  doctorName: 'Synthetic doctor', patientId: 'synthetic-patient', patientName: 'Synthetic patient',
  medicines: [sampleMedicine], date: '2026-04-15T12:00:00Z', confidence: 0,
};

describe('Doctor prescription workspace', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => setLang('en'));
    api.listPrescriptions.mockResolvedValue({ prescriptions: [], nextCursor: null });
    api.listPrescribingRecipients.mockResolvedValue([{ id: 'synthetic-patient', name: 'Synthetic patient' }]);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    await act(async () => setLang('en'));
    vi.unstubAllGlobals();
  });

  const render = () => act(async () => root.render(<DoctorPrescriptionPage/>));

  function button(label: string, area: ParentNode = host) {
    return [...area.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent?.trim() === label);
  }

  async function click(label: string, area: ParentNode = host) {
    const element = button(label, area);
    expect(element, label).toBeDefined();
    await act(async () => element!.click());
  }

  function control(label: string, area: ParentNode = host) {
    const target = [...area.querySelectorAll('label')].find((entry) => entry.textContent?.trim() === label);
    expect(target, label).toBeDefined();
    const input = document.getElementById(target!.htmlFor);
    expect(input, label).not.toBeNull();
    return input as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  }

  async function setField(label: string, value: string, area: ParentNode = host) {
    const input = control(label, area);
    const Type = input instanceof HTMLSelectElement ? HTMLSelectElement
      : input instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(Type.prototype, 'value')!.set!;
    set.call(input, value);
    await act(async () => input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })));
  }

  async function enterManualPrescription() {
    await click('New manual prescription');
    await setField('Patient', 'synthetic-patient');
    await setField('Name', sampleMedicine.name);
    await setField('Dosage', sampleMedicine.dosage);
    await setField('Frequency', sampleMedicine.frequency);
    await setField('Duration', sampleMedicine.duration);
  }

  it('reviews the exact saved draft and never creates a replacement', async () => {
    const first: Prescription = { ...result, id: 'first-draft', status: 'pending', extractionStatus: 'extracted',
      patientName: 'First synthetic patient', medicines: [{ ...sampleMedicine, name: 'First sample' }] };
    const selected: Prescription = { ...first, id: 'selected-draft', patientName: 'Second synthetic patient', medicines: [sampleMedicine] };
    api.listPrescriptions.mockResolvedValue({ prescriptions: [first, selected], nextCursor: null });
    api.getSavedPrescriptionDraft.mockResolvedValue(selected);
    api.confirmPrescription.mockResolvedValue({ ...result, id: selected.id });
    await render();
    const selectedCard = [...host.querySelectorAll('.rx-card')].find(card => card.textContent?.includes('Second synthetic patient'))!;
    await click('Review', selectedCard);
    expect(api.getSavedPrescriptionDraft).toHaveBeenCalledExactlyOnceWith(selected.id, expect.any(AbortSignal));
    expect(host.textContent).toContain('Second synthetic patient');
    expect(host.textContent).not.toContain('First sample');
    expect(host.querySelector('input[type="file"]')).toBeNull();
    expect(button('Confirm and publish prescription')?.disabled).toBe(true);
    await setField('Dosage', 'Reviewed fixture amount');
    await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await click('Confirm and publish prescription');
    expect(api.confirmPrescription).toHaveBeenCalledExactlyOnceWith(selected.id, [{ ...sampleMedicine, dosage: 'Reviewed fixture amount' }]);
    expect(api.createPrescription).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Prescription published');
  });

  it('opens a deep-linked draft and discards it only after explicit confirmation', async () => {
    const draft: Prescription = { ...result, id: 'linked-draft', status: 'pending', extractionStatus: 'extracted' };
    api.getSavedPrescriptionDraft.mockResolvedValue(draft);
    api.discardSavedPrescriptionDraft.mockResolvedValue({ id: draft.id, status: 'discarded' });
    const close = vi.fn();
    await act(async () => root.render(<DoctorPrescriptionPage draftId={draft.id} onDraftChange={close}/>));
    await click('Discard draft');
    expect(api.discardSavedPrescriptionDraft).not.toHaveBeenCalled();
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Discard this unpublished draft?');
    await click('Cancel', dialog);
    expect(api.discardSavedPrescriptionDraft).not.toHaveBeenCalled();
    await click('Discard draft');
    await click('Discard draft', host.querySelector('[role="dialog"]')!);
    expect(api.discardSavedPrescriptionDraft).toHaveBeenCalledExactlyOnceWith(draft.id);
    expect(close).toHaveBeenCalledExactlyOnceWith(null);
    expect(api.confirmPrescription).not.toHaveBeenCalled();
  });

  it('does not make a write when a stale deep link cannot be loaded', async () => {
    api.getSavedPrescriptionDraft.mockRejectedValue({ status: 404 });
    await act(async () => root.render(<DoctorPrescriptionPage draftId="missing-draft"/>));
    expect(host.textContent).toContain('This draft is no longer available');
    expect(button('Confirm and publish prescription')).toBeUndefined();
    expect(button('Discard draft')).toBeUndefined();
  });

  it('validates medicine fields and publishes only after explicit review, with no pharmacy input', async () => {
    api.createManualPrescription.mockResolvedValue(result);
    await render();
    await click('New manual prescription');
    await click('Review prescription');
    expect(host.textContent).toContain('This field is required');
    expect(api.createManualPrescription).not.toHaveBeenCalled();

    expect([...host.querySelectorAll('select option')].map((option) => option.textContent))
      .toEqual(['No patient selected.', 'Synthetic patient']);
    await setField('Patient', 'synthetic-patient');
    await setField('Name', sampleMedicine.name);
    await setField('Dosage', sampleMedicine.dosage);
    await setField('Frequency', sampleMedicine.frequency);
    await setField('Duration', sampleMedicine.duration);
    await setField('Diagnosis', 'Fixture diagnosis');
    await setField('Reason', 'Fixture reason');
    await setField('Notes', 'Fixture note');
    await click('Add Medication');
    const removeRow = host.querySelector<HTMLButtonElement>('[aria-label="Remove medicine 2"]')!;
    expect(removeRow).not.toBeNull();
    await act(async () => removeRow.click());

    await click('Review prescription');
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Verify before publishing');
    expect(dialog.textContent).toContain('Synthetic patient');
    expect(api.createManualPrescription).not.toHaveBeenCalled();
    await click('Publish prescription', dialog);
    expect(api.createManualPrescription).toHaveBeenCalledExactlyOnceWith({
      patientId: 'synthetic-patient', diagnosis: 'Fixture diagnosis', reason: 'Fixture reason', notes: 'Fixture note',
      items: [sampleMedicine],
    });
    expect(host.textContent).toContain('Prescription published');
    expect(host.textContent).toContain('Fixture medicine');
    expect(host.textContent).toContain('Awaiting patient choice');
  });

  it('keeps published pharmacy information read-only and never exposes a legacy link', async () => {
    api.listPrescriptions.mockResolvedValue({ prescriptions: [{
      ...result, pharmacyName: 'Synthetic Pharmacy', pharmacyId: 'synthetic-pharmacy', orderStatus: 'received',
      fulfillmentLink: '/f/unused-synthetic-marker', linkToken: 'unused-synthetic-marker',
    }], nextCursor: null });
    await render();
    expect(host.textContent).toContain('Synthetic Pharmacy');
    expect(host.textContent).toContain('Received');
    expect(host.querySelector('a[href^="/f/"]')).toBeNull();
    expect(host.textContent).not.toContain('unused-synthetic-marker');
    expect(button('Select a Pharmacy')).toBeUndefined();
  });

  it('does not retry an unverified network publication until the list can be checked', async () => {
    api.createManualPrescription.mockRejectedValue(new Error('Fixture connection loss'));
    await render();
    await enterManualPrescription();
    await click('Review prescription');
    await click('Publish prescription');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Publication could not be verified');
    expect(button('Review prescription')?.disabled).toBe(true);
    expect(api.createManualPrescription).toHaveBeenCalledTimes(1);
    await click('Check prescriptions');
    expect(api.listPrescriptions).toHaveBeenCalledTimes(2);
  });

  it('keeps extracted data unsubmitted until a human verifies the original and patient', async () => {
    api.extractPrescription.mockResolvedValue({
      items: [sampleMedicine], fields: { patientName: 'Synthetic patient', date: null },
      rawText: 'Synthetic fixture text', ocrConfidence: null, warnings: [],
    });
    api.createPrescription.mockResolvedValue({ id: 'draft-1' });
    api.confirmPrescription.mockResolvedValue(result);
    await render();
    await click('New extraction');
    const file = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(file, 'files', { configurable: true, value: [new File(['fixture'], 'fixture.pdf')] });
    await act(async () => file.dispatchEvent(new Event('change', { bubbles: true })));
    await setField('Patient', 'synthetic-patient');
    expect(button('Confirm and publish prescription')?.disabled).toBe(true);
    expect(api.createPrescription).not.toHaveBeenCalled();
    const checkbox = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => checkbox.click());
    await click('Confirm and publish prescription');
    expect(api.createPrescription).toHaveBeenCalledExactlyOnceWith({
      patientId: 'synthetic-patient', extractionConfidence: undefined, items: [sampleMedicine],
    });
    expect(api.confirmPrescription).toHaveBeenCalledExactlyOnceWith('draft-1', [sampleMedicine]);
    expect(host.textContent).toContain('Prescription published');
  });
});
