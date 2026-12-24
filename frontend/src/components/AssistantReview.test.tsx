import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantReply } from '../types';
import { ClinicalSummaryPanel } from './ClinicalSummaryPanel';
import { DocumentReview } from './DocumentReview';
import { ToastProvider } from './ui';
import { EmergencyPage } from '../pages/EmergencyPage';
import { DoctorPrescriptions } from '../pages/doctor';
import { setLang } from '../i18n';

const api = vi.hoisted(() => ({
  emergencyProfile: vi.fn(),
  emergencyChatStream: vi.fn<(token:string,text:string,language:string,options:unknown)=>Promise<AssistantReply>>(),
  clinicalSummary: vi.fn(),
  reportIssue: vi.fn(),
  listPrescriptions: vi.fn(),
  listPrescribingRecipients: vi.fn(),
  extractPrescription: vi.fn(),
  createPrescription: vi.fn(),
  confirmPrescription: vi.fn(),
}));
vi.mock('../api/client', () => api);
vi.mock('../api/emergency-stream', () => ({emergencyChatStream:api.emergencyChatStream}));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ session: { user: { uid:'fixture-doctor', role:'doctor' } } }),
}));

describe('Plan 04: assistant and draft review', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await act(async()=>setLang('en'));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async()=>root.unmount());
    host.remove();
    await act(async()=>setLang('en'));
    vi.unstubAllGlobals();
  });

  async function render(children: React.ReactNode, path='/') {
    await act(async()=>root.render(<MemoryRouter initialEntries={[path]}><ToastProvider>{children}</ToastProvider></MemoryRouter>));
  }

  async function click(label: string) {
    const button = [...host.querySelectorAll('button')].find(b=>b.textContent?.trim()===label);
    expect(button, label).toBeDefined();
    await act(async()=>button!.click());
  }

  it('public responder sees the configured call number and retries the same request without duplicating it', async () => {
    api.emergencyProfile.mockResolvedValue({ emergencyNumber:'12345', visible:{initials:'S.P'}, settings:{aiChatbotEnabled:true} });
    api.emergencyChatStream.mockRejectedValueOnce({status:503}).mockResolvedValueOnce({
      text:'Fixture navigation response.', confidence:'High', sources:['Official reference fixture'], reviewStatus:'needs_physician_review',
    });
    await render(<Routes><Route path="/emergency/:token" element={<EmergencyPage/>}/></Routes>,'/emergency/fixture');
    expect(host.querySelector('a[href="tel:12345"]')).not.toBeNull();
    await click('Ask Emergency First-Aid AI');
    expect(host.querySelector('[role="dialog"]')?.textContent).not.toContain('S.P');
    expect(host.querySelector('[role="dialog"] a[href="tel:12345"]')).not.toBeNull();
    await click('Ask AI');
    const input = host.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Collapse and not breathing');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const send = host.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Send"]')!;
    expect(send.disabled).toBe(false);
    await act(async () => send.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('temporarily unavailable');
    await click('Retry');
    expect(api.emergencyChatStream.mock.calls).toEqual([
      ...Array.from({length:2},() => ['fixture','Collapse and not breathing','en',expect.objectContaining({
        signal:expect.any(AbortSignal), onChunk:expect.any(Function),
      })]),
    ]);
    expect(host.querySelectorAll('.chat-log .me')).toHaveLength(1);
    const chat = host.querySelector('.chat-log')?.textContent;
    expect(chat).toContain('Official reference fixture');
    expect(chat).toContain('requires physician review');
    expect(chat).not.toContain('High');
  });

  it('clinical summary retries scoped to the same patient and shows actual evidence and dates', async () => {
    api.clinicalSummary.mockRejectedValueOnce({status:503}).mockResolvedValueOnce({
      text:'Synthetic evidence summary.', confidence:'Moderate', dateRange:{from:'2025-10-01',to:'2025-11-02'},
      evidence:[{type:'record',date:'2025-11-02',source:'Synthetic chart source'}], disclaimer:'Fixture disclaimer.',
    });
    await render(<ClinicalSummaryPanel patientId="fixture-patient" title="Clinical Summary" auto/>);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('temporarily unavailable');
    await click('Retry');
    expect(api.clinicalSummary.mock.calls).toEqual([['fixture-patient','en'],['fixture-patient','en']]);
    expect(host.textContent).toContain('2025-10-01');
    expect(host.textContent).toContain('2025-11-02');
    expect(host.textContent).toContain('Synthetic chart source');
    expect(host.textContent).toContain('Fixture disclaimer.');
  });

  it('OCR progress and uncertainty are explicit before any prescription persistence', async () => {
    api.listPrescriptions.mockResolvedValue({ prescriptions: [], nextCursor: null });
    api.listPrescribingRecipients.mockResolvedValue([]);
    let finish!: (result:unknown)=>void;
    api.extractPrescription.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
    await render(<DoctorPrescriptions/>);
    await click('New extraction');
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input).not.toBeNull();
    const file = new File(['synthetic pdf fixture'], 'synthetic.pdf',{type:'application/pdf'});
    Object.defineProperty(input,'files',{configurable:true,value:[file]});
    await act(async()=>input.dispatchEvent(new Event('change',{bubbles:true})));
    expect(host.querySelector('progress')).not.toBeNull();
    await act(async()=>finish({
      rawText:'Synthetic document', fields:{patientName:null,date:null}, fieldStatus:{patientName:'uncertain',date:'missing'},
      ocrConfidence:null, items:[], warnings:[],
    }));
    expect(host.textContent).toContain('Unconfirmed draft');
    expect(host.textContent).toContain('Unclear on the document');
    expect(host.querySelector('progress')).toBeNull();
    expect(api.createPrescription).not.toHaveBeenCalled();
    expect(api.confirmPrescription).not.toHaveBeenCalled();
  });

  it('document review labels missing and uncertain fields in Arabic without inventing values', async () => {
    await act(async()=>setLang('ar'));
    await render(<DocumentReview fields={{patientName:null,date:null}} fieldStatus={{patientName:'uncertain',date:'missing'}}/>);
    expect(document.documentElement.dir).toBe('rtl');
    expect(host.textContent).toContain('مسودة غير مؤكدة');
    expect(host.textContent).toContain('غير واضح في المستند');
    expect(host.textContent).toContain('لم يُستخرج');
    expect(host.textContent).not.toContain('%');
  });
});
