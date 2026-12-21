import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../i18n';
import { HospitalOverviewPage, PlatformOverviewPage } from './index';

const { load } = vi.hoisted(() => ({ load:vi.fn() }));
vi.mock('../../../api/admin', () => ({ adminApi:load }));

const hospital = {
  generatedAt:'2026-12-20T12:00:00.000Z', minimumPatients:5,
  windows:{periodStart:'2026-11-20T12:00:00.000Z'},
  patients:{registeredTotal:19,new:null,active:12},
  doctors:{total:3,active:2,pendingInvitations:1,workload:[]},
  records:{ byMonth:[
    {month:'2026-07',records:7,visits:6}, {month:'2026-08',records:99,visits:99}, {month:'2026-09',records:85,visits:85},
    {month:'2026-10',records:12,visits:7}, {month:'2026-11',records:null,visits:null}, {month:'2026-12',records:13,visits:null},
  ], byType:[] },
  prescriptions:{byWeek:[],byStatus:[]},
  messaging:{meanFirstResponseMinutes:null,unanswered:null},
  coverage:{consent:{percent:null}, emergency:{percent:54.2}},
  mix:{ageBands:[],sex:[],conditions:[]},
  attention:{pendingInvitations:[],doctorsWithoutRecentActivity:[],unansweredMessages:null},
};
const platform = {
  generatedAt:'2026-12-20T12:00:00.000Z', minimumPatients:5,
  window:{from:'2026-11-21T00:00:00.000Z'}, unavailableSources:[],
  organizations:{ pendingApprovalCount:3, pendingApprovals:[], newByMonth:[],
    byTypeAndStatus:{hospital:{active:4,pending:0,suspended:0,removed_soft:0,unknown:0}}},
  users:{byRole:{doctor:8},active:{daily:0,weekly:5,monthly:8},registrationsByMonth:[]},
  records:{uploadsByDay:null,ocrSuccessRate:null,fieldCorrectionRate:null},
  prescriptions:{issued:null,assigned:null,fulfilled:null,assignmentRate:null,fulfillmentRate:null,
    averagePharmacyFirstResponseMs:null,topPharmacies:[]},
  ai:{doctor:{auditedResponses:null},publicEmergency:{auditedResponses:null}},
  emergency:{issuedQr:null,issuedNfc:null,qrViews:null,nfcViews:null},
  security:{failedLogins:2,forbidden:3,revokedSessions:0,auditEvents:42},
  api:{auditedRequests:8,serverErrorRate:.125,p95LatencyMs:null},
};

describe('Plan 09 admin overview widgets', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    load.mockReset();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async()=>setLang('en'));
  });
  afterEach(async () => {
    await act(async()=>root.unmount());
    host.remove();
    await act(async()=>setLang('en'));
    vi.unstubAllGlobals();
  });
  const render = async (child:React.ReactNode) => {
    await act(async()=>root.render(<MemoryRouter>{child}</MemoryRouter>));
  };
  const click = async (inNode:ParentNode,label:string) => {
    const button = [...inNode.querySelectorAll('button')].find(button=>button.textContent === label);
    expect(button).toBeDefined();
    await act(async()=>button!.click());
  };

  it('keeps platform metrics mounted when integrations fail and retries only that request', async () => {
    let failed = false;
    load.mockImplementation(async (path:string) => {
      if (path==='/admin/metrics') return platform;
      if (!failed) { failed=true; throw new Error('internal synthetic error'); }
      return { services:[{name:'Fixture service',state:'Missing',verified:false}] };
    });
    await render(<PlatformOverviewPage/>);
    expect(host.querySelector('h1')?.textContent).toBe('Platform overview');
    const insight = host.querySelector('[data-testid="widget-platform-integrations"]')!;
    expect(insight.querySelector('[role="alert"]')?.textContent).toContain('This metric could not load.');
    expect(insight.textContent).not.toContain('internal synthetic error');
    expect(host.querySelector('[data-testid="metric-platform-organizations"]')?.textContent).toBe('3');
    expect(host.querySelector('[data-testid="widget-platform-activity"]')?.textContent).toContain('0');
    await click(insight,'Retry');
    expect(load.mock.calls.map(([path])=>path).sort()).toEqual(['/admin/integration-health','/admin/integration-health','/admin/metrics']);
    expect(insight.textContent).toContain('Fixture service');
    expect(insight.textContent).toContain('Not configured');
    expect(insight.textContent).not.toContain('Working');
    expect(host.querySelector('[data-testid="metric-platform-organizations"]')?.textContent).toBe('3');
  });

  it('exposes a named, focusable chart and preserves the exact recorded table on narrow layouts', async () => {
    load.mockResolvedValue(hospital);
    await render(<HospitalOverviewPage/>);
    const panel = host.querySelector('[data-testid="widget-hospital-records"]')!;
    const plot = panel.querySelector<HTMLElement>('[aria-label="Trend chart: Records / Visits"]')!;
    expect(plot.tabIndex).toBe(0);
    expect(plot.dir).toBe('ltr');
    expect(document.getElementById(plot.getAttribute('aria-describedby')!)?.textContent).toContain('The table shows exact values.');
    await click(panel, 'View as table');
    const rows = [...panel.querySelectorAll('tbody tr')];
    expect(rows[rows.length - 1]?.querySelectorAll('td')[0]?.textContent).toBe('13');
    expect(rows[rows.length - 1]?.querySelectorAll('td')[1]?.textContent).toBe('Not available');
    expect(rows[rows.length - 1]?.querySelector('th')?.textContent).toContain('Current period is partial.');
    expect(load.mock.calls).toEqual([['/hospital-admin/analytics']]);
  });

  it('isolates a missing hospital data branch and never sends a tenant or period parameter when retrying', async () => {
    const {records:_records,...withoutRecords} = hospital;
    load.mockResolvedValueOnce(withoutRecords).mockResolvedValueOnce(hospital);
    await render(<HospitalOverviewPage/>);
    const panel = host.querySelector('[data-testid="widget-hospital-records"]')!;
    const patient = host.querySelector('[data-testid="metric-hospital-roster"]')!;
    expect(patient.textContent).toBe('19');
    expect(load.mock.calls).toEqual([['/hospital-admin/analytics']]);
    expect(panel.querySelector('[role="alert"]')).not.toBeNull();
    await click(panel,'Retry');
    expect(load.mock.calls).toEqual([['/hospital-admin/analytics'],['/hospital-admin/analytics']]);
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    expect(patient.textContent).toBe('19');
    expect(panel.querySelector('svg')).not.toBeNull();
  });

  it('withholds a structurally invalid chart without withholding its healthy sibling', async () => {
    load.mockResolvedValue({ ...hospital, records:{ byMonth:[null], byType:[{type:'lab',count:7}] } });
    await render(<HospitalOverviewPage/>);
    const panels = [...host.querySelectorAll('section')];
    const monthly = host.querySelector('[data-testid="widget-hospital-records"]')!;
    const byType = panels.find(panel=>panel.querySelector('h2')?.textContent === 'Records by type · 30 days');
    expect(monthly.querySelector('[role="alert"]')?.textContent).toContain('This metric could not load.');
    expect(byType?.querySelector('[role="alert"]')).toBeNull();
    expect(byType?.textContent).toContain('7');
    expect(host.querySelector('[data-testid="metric-hospital-roster"]')?.textContent).toBe('19');
  });

  it('compares only aligned complete visible periods and shows withheld table cells without invented numbers', async () => {
    load.mockResolvedValue(hospital);
    await render(<HospitalOverviewPage/>);
    const area = host.querySelector('[data-testid="widget-hospital-records"]')!;
    const selector = host.querySelector('select')!;
    await act(async()=>{ selector.value='3'; selector.dispatchEvent(new Event('change',{bubbles:true})); });
    const comparison = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async()=>comparison.click());
    await click(area,'View as table');
    const rows = [...area.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('Oct 2026');
    expect(rows[0].textContent).toContain('Jul 2026');
    expect(rows[0].textContent).toContain('12');
    expect(rows[0].textContent).toContain('7');
    expect(rows[1].textContent).toContain('Not available');
    expect(rows[1].textContent).not.toContain('99');
    expect(rows[2].textContent).toContain('Current period is partial');
    expect(rows[2].textContent).not.toContain('85');
    expect(load.mock.calls).toEqual([['/hospital-admin/analytics']]);
    expect(host.querySelector('a[href="/app/hospital/patients"]')).not.toBeNull();
  });

  it('keeps organization status colors semantic when a separate trend comparison changes', async () => {
    load.mockImplementation(async (path: string) => path === '/admin/metrics' ? platform : { services: [] });
    await render(<PlatformOverviewPage />);
    const widget = [...host.querySelectorAll('section')].find(section =>
      section.querySelector('h2')?.textContent === 'Organizations by type and status')!;
    const styles = () => [...widget.querySelectorAll<HTMLElement>('.admin-dash-bar-value')].slice(0, 5)
      .map(chip => chip.style.borderColor);
    expect(styles()).toEqual([
      'var(--status-ok)', 'var(--status-caution)', 'var(--status-danger)', 'var(--status-neutral)', 'var(--status-info)',
    ]);
    const compare = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => compare.click());
    expect(styles()).toEqual([
      'var(--status-ok)', 'var(--status-caution)', 'var(--status-danger)', 'var(--status-neutral)', 'var(--status-info)',
    ]);
    await click(widget,'View as table');
    expect(widget.querySelector('table')?.textContent).toContain('4');
  });

  it('renders RTL Arabic dashboard headings and public-language analytics labels', async () => {
    load.mockResolvedValue(hospital);
    await act(async()=>setLang('ar'));
    await render(<HospitalOverviewPage/>);
    expect(document.documentElement.dir).toBe('rtl');
    expect(host.querySelector('h1')?.textContent).toBe('نظرة عامة على المستشفى');
    expect(host.querySelector('[data-testid="metric-hospital-roster"]')?.textContent).toBe('١٩');
    expect(host.querySelector('[data-testid="widget-hospital-records"]')?.textContent).toContain('عرض كجدول');
  });
});
