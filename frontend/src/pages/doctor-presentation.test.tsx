import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { setLang } from '../i18n';
import { DoctorDashboard, DoctorPatients, DoctorReports, PatientViewer } from './doctor';

const api = vi.hoisted(() => ({
  searchPatients: vi.fn(), list: vi.fn(), reportText: vi.fn(), downloadReport: vi.fn(),
  getPatient: vi.fn(), listRecords: vi.fn(), listArchivedRecords: vi.fn(),
}));
vi.mock('../api/client', () => api);
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session:{user:{uid:'synthetic-doctor',name:'Synthetic Doctor',role:'doctor'}} }) }));

describe('clinician presentation preserves existing scoped actions', () => {
  let host:HTMLDivElement;
  let root:Root;
  beforeEach(async()=>{
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    host=document.createElement('div'); document.body.append(host); root=createRoot(host);
    await act(async()=>setLang('en'));
    api.searchPatients.mockResolvedValue([{id:'synthetic-patient',name:'Synthetic Patient',phone:'',nationalId:'',bloodGroup:'O+',
      allergies:['Synthetic string label',{name:'Synthetic recorded allergen',severity:'critical'}]}]);
    api.list.mockResolvedValue([]);
    api.listArchivedRecords.mockResolvedValue([]);
    api.getPatient.mockResolvedValue({name:'Synthetic Patient',allergies:['Synthetic allergy'],bloodGroup:'O+'});
  });
  afterEach(async()=>{
    await act(async()=>root.unmount()); host.remove(); vi.unstubAllGlobals();
  });
  async function render(child:React.ReactNode) {
    await act(async()=>root.render(<MemoryRouter><ToastProvider>{child}</ToastProvider></MemoryRouter>));
  }
  it('shows actual structured and legacy allergy names, not object text, with the original chart link',async()=>{
    await render(<DoctorPatients/>);
    const search=host.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search?.labels?.[0]?.textContent).toBe('Search patients');
    expect(search?.getAttribute('dir')).toBe('auto');
    const row=host.querySelector('table.data-table--stack tbody tr')!;
    expect(row.querySelector('[data-label="Allergies"]')?.textContent).toBe('Synthetic string label, Synthetic recorded allergen');
    expect(row.textContent).not.toContain('[object Object]');
    expect(row.querySelector('[data-label="Action"] a')?.getAttribute('href')).toBe('/app/doctor/patients/synthetic-patient');
  });
  it('does not turn a condition count into a queue status or a cancelled prescription into a draft',async()=>{
    api.searchPatients.mockResolvedValue([{id:'synthetic-patient',name:'Synthetic Patient',chronicDiseases:['Recorded A','Recorded B']}]);
    api.list.mockResolvedValue([
      {id:'cancelled',status:'cancelled',extractionStatus:'cancelled',medicines:[{name:'Cancelled fixture'}]},
      {id:'draft',status:'pending',extractionStatus:'extracted',medicines:[{name:'Recorded draft fixture'}]},
    ]);
    await render(<DoctorDashboard/>);
    const row=host.querySelector('tbody tr')!;
    expect(row.querySelector('[data-label="Status"]')).toBeNull();
    expect(row.textContent).not.toMatch(/waiting|in progress/iu);
    expect(host.textContent).toContain('Recorded draft fixture');
    expect(host.textContent).not.toContain('Cancelled fixture');
  });

  const value=(name:string,amount:number,unit:string)=>({name,value:amount,unit});
  const record=(id:string,observedAt:string,title:string,values:ReturnType<typeof value>[])=>({
    id,observedAt,date:observedAt,title,type:'vitals',values,patientId:'synthetic-patient',institution:'Synthetic Lab',
  });
  async function view(records:unknown[]) {
    api.listRecords.mockResolvedValue(records);
    await act(async()=>root.render(<MemoryRouter initialEntries={['/app/doctor/patients/synthetic-patient']}><ToastProvider><Routes>
      <Route path="/app/doctor/patients/:id" element={<PatientViewer/>}/>
    </Routes></ToastProvider></MemoryRouter>));
    expect(api.listRecords).toHaveBeenCalledWith('synthetic-patient');
  }

  it('uses the latest observation and its own source and unit, not input order or upload time',async()=>{
    const older=record('older','2025-01-05T12:00:00Z','Older visit fixture',[
      value('Systolic',128,'mmHg'),value('Diastolic',84,'mmHg'),value('Heart Rate',75,'bpm'),
    ]);
    const newer={...record('newer','2025-02-07T08:40:00Z','Newer visit fixture',[
      value('Diastolic',76,'mmHg'),value('Systolic',118,'mmHg'),value('Heart Rate',69,'bpm'),
      value('Temperature',98.6,'°F'),value('SpO2',98,'%'),
    ]),date:'2025-02-03'};
    const upload={...older,id:'unstamped',observedAt:undefined,date:'2025-10-10',createdAt:'2025-10-10',title:'Upload date only'};
    api.getPatient.mockResolvedValue({name:'Synthetic Patient',allergies:['Synthetic allergy'],bloodGroup:'O+',gender:'unknown'});
    await view([upload,newer,older]);
    expect(host.querySelector('.identity-meta')?.textContent).toMatch(/^\s*-\s*·\s*Not recorded\s*$/);
    const pressure=host.querySelector('[data-vital="bloodPressure"]')!;
    expect(pressure.textContent).toContain('118 / 76 mmHg');
    expect(pressure.textContent).toContain('Newer visit fixture');
    expect(pressure.textContent).toContain('Synthetic Lab');
    expect(pressure.querySelector('time')?.getAttribute('datetime')).toBe('2025-02-07T08:40:00.000Z');
    expect(host.querySelector('[data-vital="heartRate"]')?.textContent).toContain('69 bpm');
    expect(host.querySelector('[data-vital="temperature"]')?.textContent).toContain('98.6 °F');
    expect(host.querySelector('[data-vital="spo2"]')?.textContent).toContain('98 %');
    expect(pressure.textContent).not.toMatch(/Older visit|Upload date/);
    expect(host.textContent).toContain('Recorded allergies:');
    expect(host.textContent).not.toMatch(/critical allergies|CRITICAL/);
  });

  it('leaves missing values and ambiguous ties explicit and never joins BP across records',async()=>{
    await view([
      record('older','2025-02-10','Older pair fixture',[value('Systolic',128,'mmHg'),value('Diastolic',79,'mmHg')]),
      record('newer','2025-03-01','New systolic fixture',[value('Systolic',121,'mmHg'),value('Heart Rate',74,'bpm')]),
      record('tie','2025-03-01','Second pulse fixture',[value('Heart Rate',97,'bpm')]),
    ]);
    const pressure=host.querySelector('[data-vital="bloodPressure"]')!;
    expect(pressure.textContent).toContain('121 mmHg');
    expect(pressure.textContent).toContain('Systolic only');
    expect(pressure.textContent).not.toContain('79');
    const pulse=host.querySelector('[data-vital="heartRate"]')!;
    expect(pulse.textContent).toContain('Several readings share this time');
    expect(pulse.textContent).not.toMatch(/74|97/);
    expect(host.querySelector('[data-vital="spo2"]')?.textContent).toContain('Not recorded');
  });

  it('does not advertise an invented report expiry, while keeping the existing measured preview request',async()=>{
    api.reportText.mockResolvedValue('Synthetic report preview.');
    await render(<DoctorReports/>);
    expect(host.textContent).not.toMatch(/auto-delete|24 hours/);
    const preview=[...host.querySelectorAll('button')].find(node=>node.textContent==='Generate preview')!;
    await act(async()=>preview.click());
    expect(api.reportText).toHaveBeenCalledWith('history',{patientId:'synthetic-patient'});
    expect(host.querySelector('pre')?.textContent).toBe('Synthetic report preview.');
  });
});
