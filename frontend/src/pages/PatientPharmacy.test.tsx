import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { setLang } from '../i18n';
import type { FulfillmentOrder, Prescription } from '../types';
import { PatientPrescriptions } from './PatientPrescriptions';
import { PharmacyChooser } from './PharmacyChooser';

const api=vi.hoisted(()=>({
  ApiError:class extends Error {constructor(public status:number){super(String(status));}},
  listPrescriptions:vi.fn(),pharmacyDirectory:vi.fn(),choosePharmacy:vi.fn(),switchPharmacy:vi.fn(),
  getFulfillmentOrder:vi.fn(),preferredPharmacy:vi.fn(),setPreferredPharmacy:vi.fn(),
}));
vi.mock('../api/client',()=>api);
vi.mock('../auth/AuthContext',()=>({useAuth:()=>({session:{user:{uid:'fixture-patient',role:'patient'}}})}));

const directory=[
  {id:'synthetic-closed',name:'Fixture Closed Pharmacy',address:'Fixture Avenue',city:'Cairo',hours:'09:00 - 17:00',open:false,distanceKm:4.1},
  {id:'synthetic-open',name:'Fixture Open Pharmacy',address:'Fixture Street',city:'Alexandria',hours:'24/7',open:true,distanceKm:2.4},
];
const rx:Prescription={
  id:'fixture-rx',doctorId:'fixture-doctor',doctorName:'Fixture Prescriber',patientId:'fixture-patient',patientName:'Fixture Patient',
  date:'2026-12-18T00:00:00.000Z',status:'confirmed',extractionStatus:'confirmed',medicines:[{
    name:'Fixture Item',dosage:'Fixture amount',frequency:'Fixture schedule',duration:'Fixture course',
  }],
};
const unassigned:FulfillmentOrder={
  id:'fixture-rx',status:'confirmed',orderStatus:null,assignmentId:null,conversationId:null,pharmacy:null,cancellationReason:null,
  date:'2026-12-18T00:00:00.000Z',updatedAt:null,canChangePharmacy:false,canAdvance:false,canCancel:false,
  items:rx.medicines.map(item=>({...item,instructions:'',dose:item.dosage})),
};
function Probe(){ return <output>{useLocation().search}</output>; }

describe('patient pharmacy choice',()=>{
  let host:HTMLDivElement;
  let root:Root;
  let priorHidden:PropertyDescriptor|undefined;
  let priorGeo:PropertyDescriptor|undefined;
  beforeEach(async()=>{
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    priorHidden=Object.getOwnPropertyDescriptor(document,'hidden');
    priorGeo=Object.getOwnPropertyDescriptor(navigator,'geolocation');
    Object.defineProperty(document,'hidden',{configurable:true,value:false});
    await act(async()=>setLang('en'));
    host=document.createElement('div');
    document.body.append(host);
    root=createRoot(host);
    api.listPrescriptions.mockResolvedValue({prescriptions:[rx],nextCursor:null});
    api.pharmacyDirectory.mockResolvedValue(directory);
    api.preferredPharmacy.mockResolvedValue({pharmacyId:null});
    api.getFulfillmentOrder.mockResolvedValue(unassigned);
  });
  afterEach(async()=>{
    await act(async()=>root.unmount());
    host.remove();
    if(priorHidden) Object.defineProperty(document,'hidden',priorHidden); else Reflect.deleteProperty(document,'hidden');
    if(priorGeo) Object.defineProperty(navigator,'geolocation',priorGeo); else Reflect.deleteProperty(navigator,'geolocation');
    vi.unstubAllGlobals();
  });

  async function render(path:string) {
    await act(async()=>root.render(<MemoryRouter initialEntries={[path]}><ToastProvider><Routes>
      <Route path="/app/patient/prescriptions" element={<PatientPrescriptions/>}/>
      <Route path="/app/patient/prescriptions/:prescriptionId/pharmacies" element={<PharmacyChooser/>}/>
      <Route path="/app/patient/messages" element={<Probe/>}/>
    </Routes></ToastProvider></MemoryRouter>));
  }

  async function click(text:string, node:ParentNode=host) {
    const button=[...node.querySelectorAll('button')].find(item=>item.textContent?.trim()===text);
    expect(button,text).toBeDefined();
    expect(button?.disabled).toBe(false);
    await act(async()=>button!.click());
  }

  it('allows choosing an approved closed pharmacy inline and opens an editable chat only after confirmation',async()=>{
    api.choosePharmacy.mockResolvedValue({...unassigned,pharmacy:directory[0],orderStatus:'received',assignmentId:'fixture-assignment',conversationId:'new-thread'});
    await render('/app/patient/prescriptions');
    const search=host.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search?.labels?.[0]?.textContent).toBe('Search prescriptions');
    expect(search?.dir).toBe('auto');
    const card=host.querySelector<HTMLElement>('[data-testid=prescription-card]')!;
    expect(card.textContent).toContain('Fixture Item');
    expect(host.textContent).toContain('Ready to pick a pharmacy');
    const choose=card.querySelector('select')!;
    expect(choose.options[1].text).toContain('Closed');
    await act(async()=>{
      choose.value='synthetic-closed';
      choose.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await click('Send & Chat',card);
    expect(api.choosePharmacy).not.toHaveBeenCalled();
    await click('Share and open chat');
    expect(api.choosePharmacy).toHaveBeenCalledWith('fixture-rx','synthetic-closed');
    expect(host.querySelector('output')?.textContent).toBe('?conversation=new-thread&availability=1');
  });

  it('uses location only after an explicit switch and never puts it in the map link',async()=>{
    const readLocation=vi.fn((success:PositionCallback)=>success({coords:{latitude:11.121,longitude:22.242}} as GeolocationPosition));
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:readLocation}});
    await render('/app/patient/prescriptions/fixture-rx/pharmacies');
    const search=host.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search?.labels?.[0]?.textContent).toBe('Search pharmacies');
    expect(search?.dir).toBe('auto');
    expect(readLocation).not.toHaveBeenCalled();
    expect(host.querySelectorAll('[data-testid=pharmacy-card]')).toHaveLength(2);
    expect(host.textContent).not.toContain('km away');
    const toggle=host.querySelector<HTMLButtonElement>('[role=switch]')!;
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    await act(async()=>toggle.click());
    expect(api.pharmacyDirectory).toHaveBeenLastCalledWith(expect.objectContaining({location:{lat:11.121,lng:22.242}}));
    expect(host.textContent).toContain('km away');
    await click('Open now');
    expect(host.querySelectorAll('[data-testid=pharmacy-card]')).toHaveLength(1);
    expect(host.querySelector('[data-testid=pharmacy-card]')?.textContent).toContain('Fixture Open Pharmacy');
    const map=host.querySelector<HTMLAnchorElement>('a[aria-label="Open pharmacy map"]')!;
    expect(map.href).toMatch(/^https:\/\/www\.openstreetmap\.org\/search/);
    expect(map.href).not.toMatch(/11\.121|22\.242|fixture-rx|fixture-patient|Fixture%20Item/);
    expect(map.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(map.rel).toContain('noreferrer');
    await act(async()=>toggle.click());
    expect(host.textContent).not.toContain('km away');
  });

  it('switches with the server assignment version and opens only the returned thread',async()=>{
    api.getFulfillmentOrder.mockResolvedValue({...unassigned,pharmacy:directory[0],orderStatus:'verifying',canChangePharmacy:true,
      assignmentId:'old-assignment',conversationId:'old-thread'});
    api.switchPharmacy.mockResolvedValue({...unassigned,pharmacy:directory[1],orderStatus:'received',
      assignmentId:'new-assignment',conversationId:'new-thread'});
    await render('/app/patient/prescriptions/fixture-rx/pharmacies');
    const matches=[...host.querySelectorAll('[data-testid=pharmacy-card]')].find(card=>card.textContent?.includes('Fixture Open Pharmacy'))!;
    await click('Switch & Chat',matches);
    await click('Change and open chat');
    expect(api.switchPharmacy).toHaveBeenCalledWith('fixture-rx','synthetic-open','old-assignment');
    expect(host.querySelector('output')?.textContent).toBe('?conversation=new-thread&availability=1');
  });
});
