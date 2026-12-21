import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { setLang } from '../../../i18n';
import type { DashboardRecord } from '../../../api/care-dashboard';
import { PatientAnalyticsPage } from './index';
import { monthlyFrequency, sharedReference } from './model';
import { measurementsFromRecords } from '../measurements';

const api = vi.hoisted(()=>({getDashboardRecords:vi.fn(),getDashboardProfile:vi.fn()}));
vi.mock('../../../api/care-dashboard',()=>api);
vi.mock('../../../auth/AuthContext',()=>({useAuth:()=>({session:{user:{uid:'patient-synthetic',role:'patient'}}})}));
vi.mock('../blood-pressure/BloodPressure',()=>({
  BloodPressure: ({adult}: {adult:boolean})=><span>{adult?'Adult bands permitted':'Adult bands not available'}</span>,
}));
vi.mock('../patient-extra',()=>({PatientExtras:()=>null,PatientExportActions:()=>null}));
vi.mock('../RecordDetail',()=>({
  DashboardRecordDetail: ({recordId,onClose}:{recordId:string;onClose:()=>void})=>
    <div role="dialog"><bdi>{recordId}</bdi><button onClick={onClose}>Close fixture</button></div>,
}));

const daysAgo=(days:number)=>new Date(Date.now()-days*86400000).toISOString();
const row=(id:string,days:number,value:number,unit:string,referenceLow:number|null,referenceHigh:number|null):DashboardRecord=>({
  id,date:daysAgo(days),type:'lab',title:'Synthetic analysis',institution:'Fixture laboratory',
  values:[{name:'HbA1c',value,unit,referenceLow,referenceHigh}],
});
const records:DashboardRecord[]=[
  row('old-fixture',50,7.1,'%',3.5,6),
  row('one-fixture',20,5.2,'%',3.5,6),
  row('two-fixture',2,5.5,'%',3.5,6),
  row('unknown-fixture',3,6.4,'%',null,null),
  row('other-unit-fixture',3,39,'mmol/mol',null,null),
  {id:'visit-fixture',type:'visit',date:daysAgo(6),title:'Synthetic visit',institution:'Fixture clinic',values:[]},
];

describe('Plan10 patient analytics',()=>{
  let host:HTMLDivElement;
  let root:Root;
  beforeEach(async()=>{
    vi.resetAllMocks();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    host=document.createElement('div');document.body.append(host);root=createRoot(host);
    await act(async()=>{
      setLang('en');
      await Promise.all([import('./LabVisuals'),import('./VisitFrequency'),import('../RecordDetail'),import('../patient-extra'),import('../blood-pressure/BloodPressure')]);
    });
    api.getDashboardRecords.mockResolvedValue({records,complete:true});
    api.getDashboardProfile.mockResolvedValue({adult:true,conditions:[],allergies:[]});
  });
  afterEach(async()=>{
    await act(async()=>root.unmount());host.remove();
    await act(async()=>setLang('en'));vi.unstubAllGlobals();
  });

  const render=async()=>await act(async()=>root.render(<MemoryRouter><PatientAnalyticsPage/></MemoryRouter>));
  const region=(id:string)=>host.querySelector(`[data-testid="${id}"]`)!;
  const click=async(node:ParentNode,label:string)=>{
    const button=[...node.querySelectorAll('button')].find(b=>b.textContent===label);
    expect(button).toBeDefined();
    await act(async()=>button!.click());
  };

  it('counts explicit ranges only and recomputes the observed period without transferring another records request',async()=>{
    await render();
    expect(host.querySelector('h1')?.textContent).toBe('Patient analytics');
    expect(region('range-overview-count').textContent).toBe('2 of 3');
    expect(host.querySelector('.care-patient-ring-number')?.textContent).toBe('66.7%');
    expect(host.textContent).not.toMatch(/health score[s]?[:\s]+\d+/i);
    await act(async()=>host.querySelector<HTMLInputElement>('input[value="30d"]')!.click());
    expect(region('range-overview-count').textContent).toBe('2 of 2');
    expect(api.getDashboardRecords).toHaveBeenCalledTimes(1);
    expect(api.getDashboardRecords.mock.calls[0][0]).toBeUndefined();
    expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(false);
  });

  it('compares like units only, and table drill-down opens the selected authorized source',async()=>{
    await render();
    const lab=region('patient-lab-section');
    await click(lab,'View as table');
    const displayed=[...lab.querySelectorAll('tbody tr')].map(tr=>tr.textContent);
    expect(displayed).toHaveLength(4);
    expect(displayed.some(row=>row?.includes('7.1'))).toBe(true);
    expect(displayed.some(row=>row?.includes('39 mmol/mol'))).toBe(false);
    expect(lab.querySelectorAll('thead th')[0].textContent).toBe('Date (UTC)');
    expect(lab.textContent).not.toContain('Recorded limits:');
    const compare=region('patient-comparison-section');
    await click(compare,'View as table');
    expect(compare.querySelectorAll('tbody tr')).toHaveLength(4);
    await click(lab,'Open source record');
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain('old-fixture');
  });

  it('selects exact plotted readings and months without tiny interactive SVG marks on a touch layout',async()=>{
    vi.stubGlobal('matchMedia', () => ({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
    await render();
    const lab=region('patient-lab-section');
    const pick=(scope:ParentNode,label:string)=>[...scope.querySelectorAll('label')]
      .find(node=>node.textContent===label)?.control as HTMLSelectElement | undefined;
    const readings=pick(lab,'Select a plotted reading')!;
    expect(readings).toBeInstanceOf(HTMLSelectElement);
    expect(lab.querySelector('svg [role="button"]')).toBeNull();
    expect(region('patient-comparison-section').querySelector('svg [role="button"]')).toBeNull();
    expect(pick(region('patient-comparison-section'),'Select a plotted reading')).toBeInstanceOf(HTMLSelectElement);
    expect(pick(region('patient-visit-frequency-section'),'Select a plotted month')).toBeInstanceOf(HTMLSelectElement);
    const older=[...readings.options].find(option=>option.textContent?.includes('7.1'));
    expect(older).toBeDefined();
    await act(async()=>{readings.value=older!.value;readings.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(lab.querySelector('.care-patient-tooltip')?.textContent).toContain('7.1 %');
    await click(lab,'Open source record');
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain('old-fixture');
    await act(async()=>setLang('ar'));
    expect(pick(lab,'اختر قراءة من الرسم')?.dir).toBe('auto');
  });

  it('preserves readings and ranges when a separate profile read fails and retries only that source',async()=>{
    api.getDashboardProfile.mockReset().mockRejectedValueOnce({status:503})
      .mockResolvedValueOnce({adult:true,conditions:[],allergies:[]});
    await render();
    const pressure=region('patient-bp-section');
    expect(pressure.textContent).toContain('Adult bands not available');
    expect(pressure.querySelector('[role="alert"]')?.textContent).toContain('Adult reference eligibility could not be checked.');
    expect(region('range-overview-count').textContent).toBe('2 of 3');
    await click(pressure,'Retry');
    expect(pressure.textContent).toContain('Adult bands permitted');
    expect(pressure.querySelector('[role="alert"]')).toBeNull();
    expect(api.getDashboardProfile).toHaveBeenCalledTimes(2);
    expect(api.getDashboardRecords).toHaveBeenCalledTimes(1);
  });

  it('does not report complete-period aggregates when only some records were returned',async()=>{
    api.getDashboardRecords.mockResolvedValue({records,complete:false});
    await render();
    expect(host.querySelector('[data-testid="range-overview-count"]')).toBeNull();
    expect(region('patient-range-section').textContent).toContain('The history response is incomplete');
    expect(region('patient-visit-frequency-section').textContent).toContain('The history response is incomplete');
    expect(region('patient-lab-section').textContent).toContain('Lab value trends');
    await click(region('patient-lab-section'),'View as table');
    expect(region('patient-lab-section').querySelectorAll('tbody tr')).toHaveLength(4);
  });

  it('keeps type and institution visit summaries distinct, and never interpolates missing reference limits',async()=>{
    await render();
    const frequency=region('patient-visit-frequency-section');
    const select=frequency.querySelector('select')!;
    await act(async()=>{select.value='institution';select.dispatchEvent(new Event('change',{bubbles:true}));});
    await click(frequency,'View as table');
    expect(frequency.querySelector('thead')?.textContent).toContain('Fixture clinic');
    expect(frequency.querySelector('thead')?.textContent).not.toContain('Fixture laboratory');
    expect(frequency.querySelector('tbody td')?.textContent).toBe('1');
    expect(sharedReference(measurementsFromRecords([records[0],records[1]]))).toEqual([3.5,6]);
    expect(sharedReference(measurementsFromRecords([records[0],records[3]]))).toBeNull();
    expect(typeof monthlyFrequency).toBe('function');
  });
});
