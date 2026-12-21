import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../api/client';
import type { DashboardRecord } from '../../../api/care-dashboard';
import { setLang } from '../../../i18n';
import { DoctorAnalyticsPage } from './DoctorAnalyticsPage';
import { comparisonCsv } from './doctor-export';
import { measurementsFromRecords } from '../measurements';

const api=vi.hoisted(()=>({
  getDashboardRecipients:vi.fn(), getDashboardRecords:vi.fn(), getDashboardRecord:vi.fn(),
  getDashboardSummary:vi.fn(), downloadDashboardHistory:vi.fn(),
}));
vi.mock('../../../api/care-dashboard',()=>api);

const patient={id:'scope-consented-synthetic',name:'Synthetic Measured Patient'};
const second={id:'scope-other-consented',name:'Second Consented Patient'};
const record=(id:string,date:string,institution:string,value:number,referenceLow:number|null,referenceHigh:number|null):DashboardRecord=>({
  id,date,type:'lab',title:'Recorded synthetic HbA1c',institution,values:[{name:'HbA1c',value,unit:'%',referenceLow,referenceHigh}],
});
const north=record('authorized-north','2025-02-10','Training North Lab',5.5,4,6);
const south=record('authorized-south','2025-03-10','Training South Lab',6.5,4.5,6);
const last=record('authorized-latest','2025-04-10','Training South Lab',7.5,null,null);
const recorded={records:[last,north,south],complete:true};

describe('consented clinical dashboards',()=>{
  let host:HTMLDivElement;
  let root:Root;
  beforeEach(async()=>{
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    await act(async()=>setLang('en'));
    host=document.createElement('div');
    document.body.appendChild(host);
    root=createRoot(host);
    api.getDashboardRecipients.mockResolvedValue({patients:[patient,second],complete:true});
    api.getDashboardRecords.mockResolvedValue(recorded);
    api.getDashboardRecord.mockResolvedValue({record:south});
    api.getDashboardSummary.mockResolvedValue({
      text:'Published measurement: HbA1c 6.5 %.',confidence:'Low',sources:['Published clinical record'],
      dateRange:{from:'2025-03-10',to:'2025-03-10'},
      evidence:[{type:'measurement',source:'Published clinical record',date:'2025-03-10'}],
      disclaimer:'Clinical evidence only.',
    });
  });
  afterEach(async()=>{
    await act(async()=>root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  async function pick(value=patient.id){
    const label=[...host.querySelectorAll('label')].find(item=>item.textContent==='Consented patient');
    const select=label?.control;
    if(!(select instanceof HTMLSelectElement)) throw new Error('No patient picker');
    await act(async()=>{select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));});
    return select;
  }
  async function click(label:string,scope:ParentNode=host){
    const button=[...scope.querySelectorAll('button')].find(item=>item.textContent?.trim()===label);
    if(!button) throw new Error('No button: '+label);
    await act(async()=>button.click());
  }

  it('waits for explicit selection, preserves actual scope, and computes the clinical statistics from comparable readings',async()=>{
    await act(async()=>root.render(<DoctorAnalyticsPage/>));
    expect(api.getDashboardRecords).not.toHaveBeenCalled();
    expect(api.getDashboardSummary).not.toHaveBeenCalled();
    const select=await pick();
    expect([...select.options].map(item=>item.text)).toEqual(['Select a patient',patient.name,second.name]);
    expect(api.getDashboardRecords).toHaveBeenCalledWith(patient.id,expect.any(AbortSignal));
    const metrics=new Map([...host.querySelectorAll('dl[aria-label="Statistics"] div')].map(cell=>[
      cell.querySelector('dt')?.textContent,cell.querySelector('dd')?.textContent,
    ]));
    expect(metrics.get('n')).toBe('3');
    expect(metrics.get('Mean')).toBe('6.5');
    expect(metrics.get('SD')).toBe('1');
    expect(metrics.get('Change %')).toBe('36.36%');
    expect(metrics.get('Min–Max')).toBe('5.5 – 7.5');
    expect(window.location.href).not.toContain(patient.id);
    await click('View as table');
    expect(host.textContent).toContain('Training North Lab');
    expect(host.textContent).toContain('Training South Lab');
    expect(host.textContent).toContain('4.5 – 6 %');
    expect(host.textContent).toContain('Above recorded range');
    expect(host.textContent).toContain('No complete recorded range');
    const chosen=[...host.querySelectorAll('tbody tr')].find(row=>row.textContent?.includes('4.5 – 6 %'));
    expect(chosen).toBeDefined();
    await click('Open source record',chosen);
    await vi.waitFor(()=>expect(api.getDashboardRecord).toHaveBeenCalledWith(south.id,patient.id,expect.any(AbortSignal)));
    expect(window.location.href).not.toContain(south.id);
  });

  it('lets a touch layout select an exact plotted value and open only its authorized source',async()=>{
    vi.stubGlobal('matchMedia', () => ({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
    await act(async()=>{await import('./ComparisonPlot');root.render(<DoctorAnalyticsPage/>);});
    await pick();
    await vi.waitFor(()=>expect(host.querySelector('.doctor-analytics-plot')).not.toBeNull());
    const plot=host.querySelector('.doctor-analytics-plot')!;
    expect(plot.querySelector('svg [role="button"]')).toBeNull();
    const selector=[...plot.querySelectorAll('label')].find(label=>label.textContent==='Select a plotted reading')!.control as HTMLSelectElement;
    const option=[...selector.options].find(option=>option.textContent?.includes(' · 6.5 % · Training South Lab'));
    expect(option).toBeDefined();
    await act(async()=>{selector.value=option!.value;selector.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(plot.querySelector('[role="status"]')?.textContent).toContain('Training South Lab · 6.5 %');
    expect(api.getDashboardRecord).not.toHaveBeenCalled();
    await click('Open source record',plot);
    await vi.waitFor(()=>expect(api.getDashboardRecord).toHaveBeenCalledWith(south.id,patient.id,expect.any(AbortSignal)));
  });

  it('leaves summary independent of an unavailable measurements section and shows grounded sources after retry',async()=>{
    api.getDashboardRecords.mockRejectedValueOnce(new ApiError(503,'synthetic section unavailable'));
    api.getDashboardSummary.mockRejectedValueOnce(new ApiError(503,'synthetic summary unavailable'));
    await act(async()=>root.render(<DoctorAnalyticsPage/>));
    await pick();
    expect(host.textContent).toContain('The measurement section could not be loaded.');
    const summary=[...host.querySelectorAll('.card')].find(panel=>panel.querySelector('h2')?.textContent==='AI clinical summary');
    expect(summary).toBeDefined();
    await click('Generate',summary);
    expect(summary?.textContent).toContain('The clinical summary could not be loaded.');
    await click('Retry',summary);
    expect(summary?.textContent).toContain('Published clinical record');
    expect(summary?.textContent).toContain('2025-03-10');
    expect(summary?.textContent).toContain('Clinical evidence only.');
    expect(api.getDashboardSummary).toHaveBeenCalledWith(patient.id,'en',expect.any(AbortSignal));
    expect(host.textContent).toContain('The measurement section could not be loaded.');
  });

  it('abandons the previous patient’s delayed response on selection change',async()=>{
    let finish!: (value:typeof recorded)=>void;
    api.getDashboardRecords.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}))
      .mockResolvedValueOnce({records:[],complete:true});
    await act(async()=>root.render(<DoctorAnalyticsPage/>));
    await pick();
    const firstSignal=api.getDashboardRecords.mock.calls[0][1] as AbortSignal;
    await pick(second.id);
    expect(firstSignal.aborted).toBe(true);
    await act(async()=>finish(recorded));
    expect(host.textContent).toContain('There are no published measurements recorded');
    expect(host.textContent).not.toContain('Training South Lab');
  });

  it('clears patient data and hides dependent controls when the selected permission is revoked',async()=>{
    api.getDashboardRecords.mockRejectedValueOnce(new ApiError(403,'synthetic consent ended'));
    await act(async()=>root.render(<DoctorAnalyticsPage/>));
    await pick();
    expect(host.textContent).toContain('Access to this patient has changed');
    expect(host.textContent).not.toContain('AI clinical summary');
    expect(host.textContent).not.toContain('Download history PDF');
  });

  it('exports machine-readable measured values without account IDs or formula evaluation',()=>{
    const one=measurementsFromRecords([{...north,institution:' =label\nExample'}]);
    const csv=comparisonCsv(one);
    expect(csv).toContain('"hba1c","%",5.5,4,6');
    expect(csv).toContain('"\'=label Example"');
    expect(csv).not.toContain(north.id);
    expect(csv).not.toContain(patient.id);
  });
});
