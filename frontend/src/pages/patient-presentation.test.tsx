import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { setLang } from '../i18n';
import { PatientConsents, PatientNotifications, PatientRecords, PatientSettings } from './patient';

const api = vi.hoisted(() => ({
  list: vi.fn(), listRecords: vi.fn(), listNotifications: vi.fn(), listPatientConsents: vi.fn(), grantConsent: vi.fn(), revokeConsentApi: vi.fn(),
  readOwnEmergencyDetails: vi.fn(), getRecordClarifications: vi.fn(),
}));
vi.mock('../api/client', () => api);
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session:{user:{uid:'synthetic-patient',role:'patient'}} }) }));

describe('patient presentation uses the authorized existing content', () => {
  let host:HTMLDivElement;
  let root:Root;
  beforeEach(async()=>{
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    host=document.createElement('div');
    document.body.append(host);
    root=createRoot(host);
    await act(async()=>setLang('en'));
  });
  afterEach(async()=>{
    await act(async()=>root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function render(child:React.ReactNode) {
    await act(async()=>root.render(<MemoryRouter><ToastProvider>{child}</ToastProvider></MemoryRouter>));
  }

  it('retains values and the original action in labelled responsive record rows',async()=>{
    api.listRecords.mockResolvedValue([{ id:'synthetic-record',title:'Synthetic record',summary:'Fixture summary',
      type:'lab',date:'2026-12-06',institution:'Synthetic clinic',status:'accessible',values:[
        {name:'Unclassified fixture', value:2, unit:'U/L'},
        {name:'Flagged fixture', value:8, unit:'U/L', flag:'high'},
      ] }]);
    api.list.mockResolvedValue([]);
    await render(<PatientRecords/>);
    const search=host.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search?.labels?.[0]?.textContent).toBe('Search');
    expect(search?.dir).toBe('auto');
    const row=host.querySelector('table.data-table--stack tbody tr')!;
    expect(row.querySelector('[data-label="Institution"]')?.textContent).toBe('Synthetic clinic');
    expect(row.querySelector('[data-label="Status"]')).not.toBeNull();
    const button=row.querySelector<HTMLButtonElement>('[data-label="Action"] button')!;
    expect(button.textContent).toBe('View');
    await act(async()=>button.click());
    expect(host.querySelector('[role="dialog"] h3')?.textContent).toBe('Synthetic record');
    const statuses=[...host.querySelectorAll('[role="dialog"] tbody [data-label="Status"] .badge')];
    expect(statuses.map(badge=>badge.textContent)).toEqual(['Not recorded','High']);
    expect(statuses.map(badge=>badge.classList.contains('gray'))).toEqual([true,false]);
    expect(statuses[1].classList.contains('red')).toBe(true);
    api.getRecordClarifications.mockResolvedValue({ items:[{
      id:'fixture-clarification',text:'Correction exists without replacing the value.',createdAt:'2026-12-07T00:00:00Z',
      authorRole:'lab_staff',authorName:'Fixture lab author',
    }], mayAppend:false, nextCursor:null });
    const clarifications = [...host.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find(action=>action.textContent==='Record clarifications')!;
    await act(async()=>clarifications.click());
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain('Correction exists without replacing the value.');
    expect(host.querySelector('[role="dialog"] textarea')).toBeNull();
  });

  const dialogButton = (text:string) => [...host.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
    .find(button => button.textContent===text)!;

  it('shows the current owner array scopes and confirms before revoking the active grant',async()=>{
    const grant={ id:'synthetic-grant',granteeType:'doctor',granteeName:'Synthetic clinician',
      purpose:'Fictional visit',scope:['records','prescriptions'],status:'active',expiresAt:null };
    api.listPatientConsents.mockResolvedValueOnce([grant]).mockResolvedValueOnce([{...grant,status:'revoked'}]);
    api.revokeConsentApi.mockResolvedValue({});
    await render(<PatientConsents/>);
    const row=host.querySelector('table.data-table--stack tbody tr')!;
    expect([...row.querySelectorAll('.patient-scope-list li')].map(entry=>entry.textContent)).toEqual(['Medical records','Prescriptions']);
    expect(row.querySelector('[data-label="Status"]')?.textContent).toBe('Active');
    const button = row.querySelector<HTMLButtonElement>('[data-label="Action"] button')!;
    expect(button.textContent).toBe('Revoke');
    await act(async()=>button.click());
    expect(api.revokeConsentApi).not.toHaveBeenCalled();
    expect(api.grantConsent).not.toHaveBeenCalled();
    await act(async()=>dialogButton('Revoke').click());
    expect(api.revokeConsentApi).toHaveBeenCalledExactlyOnceWith('synthetic-grant','Patient request');
    expect(host.querySelector('table tbody tr [data-label="Status"]')?.textContent).toBe('Revoked');
    expect(host.querySelector('table tbody tr button')).toBeNull();
  });

  it('requires explicit confirmation and retains only the original finite scope, purpose and expiry for regrant',async()=>{
    const future = new Date(Date.now()+60_000).toISOString();
    const row = { id:'expired-action', granteeType:'doctor',granteeId:'synthetic-clinician',granteeName:'Synthetic clinician',
      purpose:'Fictional follow-up',scope:['records'],status:'revoked',expiresAt:future };
    api.listPatientConsents.mockResolvedValueOnce([row])
      .mockResolvedValueOnce([{...row,id:'current-duplicate',status:'active'},row]);
    api.grantConsent.mockResolvedValue({});
    await render(<PatientConsents/>);
    const grant = host.querySelector<HTMLButtonElement>('table tbody button')!;
    expect(grant.textContent).toBe('Grant');
    await act(async()=>grant.click());
    expect(api.grantConsent).not.toHaveBeenCalled();
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(row.purpose);
    await act(async()=>dialogButton('Grant').click());
    expect(api.grantConsent).toHaveBeenCalledExactlyOnceWith({granteeType:'doctor',granteeId:'synthetic-clinician',
      purpose:'Fictional follow-up',scope:['records'],expiresAt:future});
    expect([...host.querySelectorAll('table tbody button')].map(b=>b.textContent)).toEqual(['Revoke']);
    expect(api.revokeConsentApi).not.toHaveBeenCalled();
  });

  it('offers no access from expired, unknown, unlabelled and indeterminate historical rows; load failure can recover',async()=>{
    const past = new Date(Date.now()-60_000).toISOString();
    const future = new Date(Date.now()+60_000).toISOString();
    const historic = { id:'expired',granteeType:'doctor',granteeId:'clinician',granteeName:'Synthetic clinician',
      purpose:'Fictional visit',scope:['records'],status:'active',expiresAt:past };
    api.listPatientConsents.mockRejectedValueOnce(new Error('fixture failure')).mockResolvedValueOnce([
      historic,{...historic,id:'unknown',status:'pending',expiresAt:null},{...historic,id:'missing-date',status:'revoked',expiresAt:null},
      {...historic,id:'missing-scope',status:'revoked',expiresAt:future,scope:[]},{...historic,id:'missing-name',status:'revoked',expiresAt:future,granteeName:undefined},
    ]);
    await render(<PatientConsents/>);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not load your consents');
    const retry = host.querySelector<HTMLButtonElement>('[role="alert"] button')!;
    await act(async()=>retry.click());
    expect([...host.querySelectorAll('table tbody [data-label="Status"]')].map(cell=>cell.textContent))
      .toEqual(['EXPIRED','Unknown','Revoked','Revoked','Revoked']);
    expect(host.querySelector('table tbody button')).toBeNull();
    expect(host.textContent).toContain('review a new scoped request');
    expect(api.grantConsent).not.toHaveBeenCalled();
  });
  it('uses the canonical multi-contact form, separate from the sign-in contact phone',async()=>{
    api.readOwnEmergencyDetails.mockResolvedValue({ bloodGroup:'', allergies:[], chronicDiseases:[], activeMedications:[],
      primaryPhysician:'', primaryPhysicianPhone:'', emergencyContacts:[
        { name:'Fixture one', phone:'01000123456', relationship:'Friend' },
        { name:'Fixture two', phone:'01000987654', relationship:'Family' },
      ],
    });
    await render(<PatientSettings/>);
    const phones=[...host.querySelectorAll<HTMLInputElement>('input[type="tel"]')];
    expect(phones.map(input=>[input.labels?.[0]?.textContent,input.inputMode,input.dir,input.autocomplete])).toEqual([
      ['Phone Number','tel','ltr','tel'],
    ]);
    expect(host.querySelector<HTMLInputElement>('input[type="email"]')?.disabled).toBe(true);
    const editor = [...host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Edit your allergy and medication list')!;
    await act(async()=>editor.click());
    expect([...host.querySelectorAll<HTMLInputElement>('#reported-health input[type="tel"]')].map(input=>input.value))
      .toEqual(['01000123456','01000987654','']);
  });

  it('does not substitute an empty notification claim for a failed request',async()=>{
    api.listNotifications.mockRejectedValueOnce(new Error('synthetic failure')).mockResolvedValueOnce([]);
    await render(<PatientNotifications/>);
    expect(host.textContent).toContain('Could not load notifications.');
    expect(host.textContent).not.toContain('No updates yet.');
    const retry=host.querySelector<HTMLButtonElement>('[role="alert"] button')!;
    await act(async()=>retry.click());
    expect(host.textContent).toContain('No updates yet.');
    expect(host.textContent).not.toContain('Could not load notifications.');
  });
});
