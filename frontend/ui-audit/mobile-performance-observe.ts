import type { BrowserContext, Page } from '@playwright/test';
import { origin } from './mobile-performance-fixtures';

export const timingProfile = {
  viewport:{width:390,height:844},
  network:{offline:false, latency:150, downloadThroughput:200000, uploadThroughput:93750, connectionType:'cellular4g'},
  cpuRate:4, quietMs:750,
} as const;
const knownApi = new Map([
  ['/api/records','records'], ['/api/notifications','notifications'],
  ['/api/prescriptions','prescriptions'], ['/api/pharmacy/orders','pharmacy orders'],
  ['/api/analytics/dashboard/records','dashboard records'], ['/api/analytics/dashboard/profile','dashboard profile'],
  ['/api/analytics/dashboard/recipients','consented recipients'], ['/api/analytics/dashboard/medications','medications'],
  ['/api/hospital-admin/analytics','hospital analytics'], ['/api/admin/metrics','platform metrics'],
  ['/api/admin/integration-health','integration configuration'], ['/api/messages/conversations','message list'],
  ['/api/doctors/me','doctor readiness'], ['/api/auth/whoami','session sync'],
]);
type Entry = { startTime:number; duration:number };
type Shift = Entry & { hadRecentInput:boolean; value:number; sources?:{node:Node|null}[] };
type ShiftBucket = { shifts:number; associatedScore:number };
type TimingEvent = Entry & { name:string; processingStart:number; interactionId:number };
type BrowserV = {
  now:number; loadMs:number|null; fcpMs:number|null; lcpMs:number|null; cls:number;
  lastLongEnd:number|null; longTaskCount:number; tbtMs:number|null; eventDelayMs:number|null; eventDurationMs:number|null;
  shiftBuckets:Record<string,ShiftBucket>;
};
type AuditWindow = Window & { readMobileTiming?:(after?:number)=>BrowserV };
type RequestRow = { category:string; apiGroup?:string; fontGroup?:string; began:number; status?:number; completed?:number; transferred?:number; failed?:boolean };

export async function installProfile(context:BrowserContext, page:Page) {
  await page.route('**/*', route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort('blockedbyclient'));
  const cdp=await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
  await cdp.send('Network.emulateNetworkConditions',timingProfile.network);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:timingProfile.cpuRate});
  return cdp;
}

export async function observe(context:BrowserContext,page:Page) {
  const cdp=await installProfile(context,page);
  const rows=new Map<string, RequestRow>();
  let lastNetworkAt=Date.now();
  let outside=0, pageErrors=0;
  page.on('pageerror',()=>{pageErrors++;});
  cdp.on('Network.requestWillBeSent',event=>{
    const address=new URL(event.request.url);
    if (address.protocol==='data:' || address.protocol==='blob:') return;
    if (address.origin!==origin) {outside++;return;}
    const path=address.pathname.replace(/\/$/,'') || '/';
    const apiGroup=path.startsWith('/api/') ? knownApi.get(path) ??
      (path.startsWith('/api/emergency/') ? 'responder projection' : 'other authorized API') : undefined;
    const fontGroup=/^\/fonts\/IBMPlexSansArabic-[A-Za-z0-9-]+\.woff2$/.test(path) ? 'Plex Arabic'
      : /^\/fonts\/IBMPlexSans-[A-Za-z0-9-]+\.woff2$/.test(path) ? 'Plex Latin'
      : event.type==='Font' ? 'other font' : undefined;
    rows.set(event.requestId,{category:apiGroup?'api':(event.type||'other').toLowerCase(),
      ...(apiGroup?{apiGroup}:{}),...(fontGroup?{fontGroup}:{}),began:event.timestamp});
    lastNetworkAt=Date.now();
  });
  cdp.on('Network.responseReceived',event=>{
    const row=rows.get(event.requestId);
    if (row) {
      row.status=event.response.status;
      lastNetworkAt=Date.now();
    }
  });
  cdp.on('Network.loadingFinished',event=>{
    const row=rows.get(event.requestId);
    if (row) {
      row.completed=event.timestamp; row.transferred=event.encodedDataLength;
      lastNetworkAt=Date.now();
    }
  });
  cdp.on('Network.loadingFailed',event=>{
    const row=rows.get(event.requestId);
    if(row){ row.failed=true; row.completed=event.timestamp; lastNetworkAt=Date.now(); }
  });
  await page.addInitScript(()=>{
    let lcp:number|null=null;
    const shifts:(Pick<Shift,'startTime'|'hadRecentInput'|'value'> & {buckets:string[]})[]=[];
    const tasks:Entry[]=[], events:TimingEvent[]=[];
    // Fixed selectors only. Do not retain DOM nodes, class strings, data,
    // positions, or screenshots from the Layout Instability API.
    const shiftGroups:[string,string][]=[
      ['range','[data-testid="patient-range-section"]'],
      ['blood pressure','[data-testid="patient-bp-section"]'],
      ['lab trend','[data-testid="patient-lab-section"]'],
      ['lab comparison','[data-testid="patient-comparison-section"]'],
      ['visit frequency','[data-testid="patient-visit-frequency-section"]'],
      ['patient analytics layout','.care-patient-layout'],
      ['patient analytics header or extras','.care-patient-page'],
      ['shared header or dock','.topbar,.tabbar,header[role="banner"]'],
      ['main content','main'],
    ];
    const bucketsFor=(entry:Shift)=>[...new Set((entry.sources||[]).map(({node})=>{
      const element=node instanceof Element?node:node?.parentElement;
      return shiftGroups.find(([,selector])=>element?.closest(selector))?.[0]??'other';
    }))];
    const observe=(type:string, add:(list:PerformanceEntry[])=>void, extras:PerformanceObserverInit={})=>{
      if (!PerformanceObserver.supportedEntryTypes.includes(type)) return null;
      const observer=new PerformanceObserver(list=>add(list.getEntries()));
      observer.observe({type,buffered:true,...extras});
      return {flush:()=>add(observer.takeRecords())};
    };
    const observers=[
      observe('largest-contentful-paint',list=>{if(list.length)lcp=list[list.length-1].startTime;}),
      observe('layout-shift',list=>{
        for(const entry of list as Shift[]) shifts.push({startTime:entry.startTime,hadRecentInput:entry.hadRecentInput,
          value:entry.value,buckets:bucketsFor(entry)});
      }),
      observe('longtask',list=>tasks.push(...list)),
      observe('event',list=>events.push(...(list as TimingEvent[])),{durationThreshold:16} as PerformanceObserverInit),
      observe('first-input',list=>events.push(...(list as TimingEvent[]))),
    ];
    const round=(value:number|null)=>value===null?null:Number(value.toFixed(2));
    (window as AuditWindow).readMobileTiming=(after=Infinity)=>{
      observers.forEach(observer=>observer?.flush());
      const now=performance.now();
      const fcp=performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
      const nav=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
      let cls=0,start=0,last=0,score=0,windowBuckets:Record<string,ShiftBucket>={},winningBuckets:Record<string,ShiftBucket>={};
      shifts.filter(entry=>!entry.hadRecentInput).sort((a,b)=>a.startTime-b.startTime).forEach((entry,i)=>{
        if (!i || entry.startTime-last>1000 || entry.startTime-start>5000) {start=entry.startTime;score=0;windowBuckets={};}
        score+=entry.value;last=entry.startTime;
        for(const key of entry.buckets.length?entry.buckets:['unattributed']){
          const current=windowBuckets[key]??{shifts:0,associatedScore:0};
          windowBuckets[key]={shifts:current.shifts+1,associatedScore:current.associatedScore+entry.value};
        }
        if(score>cls){cls=score;winningBuckets={...windowBuckets};}
      });
      const shiftBuckets=Object.fromEntries(Object.entries(winningBuckets).map(([key,value])=>
        [key,{shifts:value.shifts,associatedScore:Number(value.associatedScore.toFixed(5))}]));
      const blocked=fcp===null || !observers[2]?null:tasks.reduce((sum,task)=>sum+Math.max(0,
        Math.min(now,task.startTime+task.duration)-Math.max(fcp,task.startTime+50)),0);
      const selected=events.filter(x=>x.startTime>=after && ['click','pointerdown','pointerup','touchstart','touchend','keydown'].includes(x.name));
      return {now,loadMs:round(nav?.loadEventEnd||null),fcpMs:round(fcp),lcpMs:round(lcp),cls:Number(cls.toFixed(5)),
        lastLongEnd:tasks.length?Math.max(...tasks.map(task=>task.startTime+task.duration)):null,
        longTaskCount:tasks.length,tbtMs:round(blocked),
        eventDelayMs:round(selected.length?Math.max(...selected.map(x=>Math.max(0,x.processingStart-x.startTime))):null),
        eventDurationMs:round(selected.length?Math.max(...selected.map(x=>x.duration)):null),shiftBuckets};
    };
  });
  const read=(after?:number)=>page.evaluate(value=>(window as AuditWindow).readMobileTiming!(value),after);
  return {
    read,
    async quiet() {
      const until=Date.now()+20_000;
      let metrics=await read();
      while (Date.now()<until) {
        metrics=await read();
        const pending=[...rows.values()].some(row=>row.completed===undefined);
        const cpuQuiet=metrics.lastLongEnd===null || metrics.now-metrics.lastLongEnd>=timingProfile.quietMs;
        if(!pending && cpuQuiet && Date.now()-lastNetworkAt>=timingProfile.quietMs) return {metrics, quiet:true};
        await new Promise(resolve=>setTimeout(resolve,120));
      }
      return {metrics,quiet:false};
    },
    transport(){
      const all=[...rows.values()];
      const received=all.filter(row=>row.transferred!==undefined);
      const groups:Record<string,number[]>={};
      for(const row of received){
        if (!row.apiGroup || row.status===undefined || row.status<200 || row.status>=300 || row.completed===undefined) continue;
        (groups[row.apiGroup]??=[]).push(Math.round((row.completed-row.began)*1000));
      }
      const bytesByCategory:Record<string,number>={};
      const fontBytes:Record<string,number>={};
      for (const row of received) {
        bytesByCategory[row.category]=(bytesByCategory[row.category]||0)+(row.transferred||0);
        if(row.fontGroup) fontBytes[row.fontGroup]=(fontBytes[row.fontGroup]||0)+(row.transferred||0);
      }
      return {
        requestCount:all.length, completed:received.length, failed:all.filter(row=>row.failed || (row.status||0)>=400).length,
        bytes:received.reduce((sum,row)=>sum+(row.transferred||0),0), bytesByCategory,fontBytes,
        blockedExternal:outside,pageErrors,emulatedApiMs:groups,
      };
    },
  };
}
