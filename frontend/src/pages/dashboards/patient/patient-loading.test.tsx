import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {expect,it,vi} from 'vitest';
import {PatientAnalyticsPage} from './index';
import type {DashboardRecords} from '../../../api/care-dashboard';
import '../../../i18n';

const api=vi.hoisted(()=>({getDashboardRecords:vi.fn(),getDashboardProfile:vi.fn()}));
vi.mock('../../../api/care-dashboard',()=>api);
vi.mock('../../../auth/AuthContext',()=>({useAuth:()=>({session:{user:{uid:'fixture',role:'patient'}}})}));
vi.mock('../patient-extra',()=>({PatientExtras:()=>null,PatientExportActions:()=>null}));

it('presents a single initial placeholder and reveals the charts after one shared read',async()=>{
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  let finish:(result:DashboardRecords)=>void=()=>{};
  api.getDashboardRecords.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  api.getDashboardProfile.mockResolvedValue({adult:true,conditions:[],allergies:[]});
  const now=Date.now();
  const rows=[5.3,5.7,7.1].map((value,i)=>({id:'synthetic-'+i, type:'lab',
    date:new Date(now - i*86400000).toISOString(),title:'Synthetic',institution:'Fixture',
    values:[{name:'HbA1c',value,unit:'%',referenceLow:3.5,referenceHigh:6}]}));
  try{
    await act(async()=>root.render(<MemoryRouter><PatientAnalyticsPage/></MemoryRouter>));
    expect(host.querySelector('.care-analytics-start [aria-busy="true"]')).not.toBeNull();
    expect(host.querySelector('.care-analytics-content')?.hasAttribute('hidden')).toBe(true);
    expect(api.getDashboardRecords).toHaveBeenCalledTimes(1);
    await act(async()=>finish({records:rows,complete:true}));
    expect(host.querySelector('.care-analytics-start')).toBeNull();
    expect(host.querySelector('.care-analytics-content')?.hasAttribute('hidden')).toBe(false);
    expect(host.querySelector('[data-testid="range-overview-count"]')?.textContent).toBe('2 of 3');
    expect(api.getDashboardRecords).toHaveBeenCalledTimes(1);
  }finally{
    await act(async()=>root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
