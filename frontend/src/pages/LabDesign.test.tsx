import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MedicalRecord } from '../types';
import { setLang } from '../i18n';
import { LabPortal } from './staff';

const api = vi.hoisted(()=>({
  searchPatients:vi.fn(), listRecords:vi.fn(), pendingRecords:vi.fn(), listArchivedRecords:vi.fn(),
  archiveRecord:vi.fn(), restoreRecord:vi.fn(), ingestRecord:vi.fn(),
}));
vi.mock('../api/client',()=>api);
vi.mock('../auth/AuthContext',()=>({useAuth:()=>({session:{user:{uid:'synthetic-lab-operator',role:'lab_staff'}}})}));

const example:MedicalRecord = {
  id:'fixture-lab-record', patientId:'fixture-lab-subject', type:'lab', title:'Synthetic laboratory record',
  institution:'Training Facility', date:'2026-04-19T10:00:00Z', confidence:96,
  values:[{name:'Training measurement',value:4,unit:'mg/L',referenceLow:2,referenceHigh:6}],
};
const archived:MedicalRecord = {...example,id:'fixture-lab-archived',title:'Synthetic archived record',lifecycle:'archived'};

describe('lab design and interaction landmarks',()=>{
  let host:HTMLDivElement;
  let root:Root;
  beforeEach(async()=>{
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    await act(async()=>setLang('en'));
    host=document.createElement('div');
    document.body.append(host);
    root=createRoot(host);
    api.searchPatients.mockResolvedValue([{id:example.patientId,name:'Synthetic participant'}]);
    api.listRecords.mockResolvedValue([example]);
    api.pendingRecords.mockResolvedValue([]);
    api.listArchivedRecords.mockResolvedValue([archived]);
    api.archiveRecord.mockResolvedValue({});
  });
  afterEach(async()=>{
    await act(async()=>root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  async function render(initialTab?:'upload'|'records'){
    await act(async()=>root.render(<MemoryRouter><LabPortal initialTab={initialTab}/></MemoryRouter>));
  }
  function control(label:string, parent:ParentNode=host) {
    return [...parent.querySelectorAll('label')].find(node=>node.textContent===label)?.control;
  }
  function byButton(label:string, parent:ParentNode=host) {
    const found=[...parent.querySelectorAll('button')].find(item=>item.textContent?.trim()===label);
    if(!found) throw new Error('Button not found: '+label);
    return found;
  }
  const activePanel=()=>host.querySelector('[role="tabpanel"]:not([hidden])');

  it('keeps the pending and upload actions intact with native labeled controls and no premature invalid error',async()=>{
    await render();
    const panel=activePanel()!;
    const input=control('Browse Files',panel) as HTMLInputElement;
    const patient=control('Patient',panel) as HTMLSelectElement;
    expect(input.type).toBe('file');
    expect(patient.required).toBe(true);
    expect(patient.getAttribute('aria-invalid')).toBeNull();
    expect(patient.options[1].text).toBe('Synthetic participant');
    const upload=[...panel.querySelectorAll('button')].find(button=>button.textContent?.trim()==='Upload');
    expect(upload?.disabled).toBe(true);
    expect(api.ingestRecord).not.toHaveBeenCalled();
  });

  it('associates Medical Records and Archives with the real tab content and visible mobile row labels',async()=>{
    await render('records');
    const records=byButton('Medical Records');
    expect(records.getAttribute('aria-selected')).toBe('true');
    const panel=activePanel()!;
    expect(records.getAttribute('aria-controls')).toBe(panel.id);
    expect((control('Search records',panel) as HTMLInputElement).type).toBe('search');
    expect(control('Record type',panel)).toBeInstanceOf(HTMLSelectElement);
    expect(panel.querySelector('table')?.classList.contains('data-table--stack')).toBe(true);
    const row=panel.querySelector('tbody tr')!;
    expect(row.querySelector('[data-label="Status"]')?.textContent).toContain('Unknown');
    expect(row.querySelector('[data-label="Action"] button')?.textContent).toContain('Archive');
    expect(row.querySelector('[data-label="Confidence"]')?.textContent).toContain('96%');
    await act(async()=>records.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})));
    expect(activePanel()?.textContent).toContain('Synthetic archived record');
    expect(activePanel()?.querySelector('[data-label="Action"] button')?.textContent).toContain('Restore');
  });

  it('keeps the existing archive confirmation and source record selected',async()=>{
    await render('records');
    await act(async()=>byButton('Archive',activePanel()!).click());
    expect(api.archiveRecord).not.toHaveBeenCalled();
    const dialog=host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain(example.title);
    await act(async()=>byButton('Archive',dialog).click());
    expect(api.archiveRecord).toHaveBeenCalledExactlyOnceWith(example.id);
    expect(api.restoreRecord).not.toHaveBeenCalled();
  });
});
