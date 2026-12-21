import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { Session } from '../types';
import { localConsentExpiry, priorConsentGrant, type PatientConsentGrant, type PatientConsentRow } from './patient-consent-model';

const session:Session={token:'fixture-access',expiresAt:'2095-01-01T00:00:00Z',user:{uid:'fixture-owner',role:'patient',name:'Fixture owner',email:'owner@example.invalid',phone:''}};
const grant:PatientConsentGrant={granteeType:'institution',granteeId:'fixture-lab',scope:['records'],purpose:'Synthetic follow-up',expiresAt:'2095-04-12T12:00:00.000Z'};
const row:PatientConsentRow={...grant,id:'fixture-grant',patientId:'fixture-owner',granteeName:'Fixture Lab',granteeKind:'laboratory',status:'active'};
const json=(o:unknown)=>new Response(JSON.stringify(o),{status:200,headers:{'Content-Type':'application/json'}});

describe('patient consent transport and eligibility',()=>{
  let api:typeof import('./client');
  const fetcher=vi.fn<typeof fetch>();
  beforeEach(async()=>{
    vi.resetModules(); fetcher.mockReset(); localStorage.clear(); vi.stubGlobal('fetch',fetcher);
    vi.stubEnv('VITE_API_MODE','api'); vi.stubEnv('VITE_API_URL','/api');
    api=await import('./client'); api.saveSession(session);
  });
  afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();localStorage.clear();});
  it('searches by authenticated POST body only, using only eligible server-projected options',async()=>{
    const hit={granteeType:'institution',granteeId:'fixture-lab',name:'Fixture Lab',kind:'laboratory',detail:'Fixture City'};
    fetcher.mockResolvedValueOnce(json({recipients:[
      {...hit,scopes:['records','prescriptions','unknown'],extra:'not retained'},
      {...hit,granteeId:'wrong-type',granteeType:'doctor',scopes:['records']},
      {...hit,granteeId:'unknown-kind',kind:'clinic',scopes:['records']},
      {...hit,granteeId:'unsupported',scopes:['emergency']}, {...hit,name:'',scopes:['records']},
    ]}));
    const signal=new AbortController().signal;
    await expect(api.searchConsentRecipients('institution','  Fixture Lab  ',signal)).resolves.toEqual([{...hit,scopes:['records']}]);
    const [url,init]=fetcher.mock.calls[0];
    expect(url).toBe('/api/consents/recipients/search');
    expect(init).toMatchObject({method:'POST',cache:'no-store',signal});
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer fixture-access');
    expect(JSON.parse(String(init?.body))).toEqual({granteeType:'institution',query:'Fixture Lab'});
    expect(localStorage.getItem('onemed.session')).toBe(JSON.stringify(session));
  });
  it('fails closed for invalid search or another role without contacting any service',async()=>{
    await expect(api.searchConsentRecipients('doctor','X')).rejects.toMatchObject({status:400});
    api.saveSession({...session,user:{...session.user,role:'doctor'}});
    await expect(api.searchConsentRecipients('doctor','Fixture')).rejects.toMatchObject({status:403});
    await expect(api.grantConsent(grant)).rejects.toMatchObject({status:403});
    await expect(api.revokeConsentApi(row.id)).rejects.toMatchObject({status:403});
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('requires positive matching server confirmation for grant and revoke',async()=>{
    fetcher.mockResolvedValueOnce(json({consent:row}))
      .mockResolvedValueOnce(json({consent:{...row,scope:['records','prescriptions']}}))
      .mockResolvedValueOnce(json({consent:{...row,status:'revoked'}}))
      .mockResolvedValueOnce(json({consent:row}))
      .mockResolvedValueOnce(json({consents:[{...row,patientId:'another-patient'}]}));
    await expect(api.grantConsent(grant)).resolves.toMatchObject({consent:row});
    await expect(api.grantConsent(grant)).rejects.toMatchObject({status:502});
    await expect(api.revokeConsentApi(row.id,'fixture')).resolves.toMatchObject({consent:{status:'revoked'}});
    await expect(api.revokeConsentApi(row.id)).rejects.toMatchObject({status:502});
    await expect(api.listPatientConsents()).rejects.toMatchObject({status:502});
    expect(fetcher.mock.calls.map(([url])=>url)).toEqual(['/api/consents','/api/consents','/api/consents/fixture-grant/revoke','/api/consents/fixture-grant/revoke','/api/consents/mine']);
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual(grant);
  });
  it('never reinterprets a legacy institution grant as a new hospital policy, or normalizes an invalid date',()=>{
    const revoked:PatientConsentRow={...row,status:'revoked'};
    expect(priorConsentGrant({...revoked,granteeKind:undefined},[],Date.now())).toBeUndefined();
    expect(priorConsentGrant({...revoked,granteeKind:'hospital',scope:['prescriptions']},[],Date.now())).toBeUndefined();
    expect(priorConsentGrant(revoked,[],Date.now())).toEqual(grant);
    // Regranting an unchanged historic clinician grant is not a new institution policy.
    expect(priorConsentGrant({...revoked,granteeType:'doctor',granteeKind:'doctor',scope:['demographics']},[],Date.now()))
      .toMatchObject({scope:['demographics'],expiresAt:grant.expiresAt});
    expect(localConsentExpiry('2095-02-30T12:00',Date.now())).toBeUndefined();
  });
});
