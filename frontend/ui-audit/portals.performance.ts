import { mkdir,writeFile,readdir,readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { expect,test } from '@playwright/test';
import { origin,applySession,signIn,responderLink,cases,probes,type Role } from './mobile-performance-fixtures';
import { observe,timingProfile } from './mobile-performance-observe';

const phase=process.env.ONEMED_PORTAL_PERF;
if(phase!=='before' && phase!=='after') throw new Error('Choose an explicit portal measurement phase.');
const diagnostic=process.env.ONEMED_PORTAL_PERF_DIAGNOSTIC;
if(diagnostic && diagnostic!=='cls' && diagnostic!=='geometry') throw new Error('Choose a supported fixed diagnostic.');
const root=fileURLToPath(new URL('../../',import.meta.url));
const output=join(root,'reports','ui','review','plan12-performance',diagnostic?phase+'-'+diagnostic+'-diagnostic':phase);
const sampleCount=diagnostic==='geometry'?1:diagnostic==='cls'?2:3;
function pct(values:number[],p:number) {
  const ordered=[...values].sort((a,b)=>a-b);
  return ordered[Math.max(0,Math.ceil(ordered.length*p)-1)] ?? null;
}
const compact=(values:(number|null)[])=>{
  const known=values.filter((x):x is number=>x!==null);
  return {n:known.length,median:pct(known,.5),p95:pct(known,.95),min:pct(known,.01),max:pct(known,1)};
};
async function json(id:string,result:object) {
  await mkdir(output,{recursive:true});
  await writeFile(join(output,id+'.json'),JSON.stringify(result,null,2)+'\n');
}
const caseOrder=[...cases].sort((a,b)=>Number(b.id==='patient-analytics-bp')-Number(a.id==='patient-analytics-bp'));

for(const scenario of caseOrder) test(scenario.id+': measure ordinary permitted mobile workflow',async ({ browser,playwright },info)=>{
  let url=origin+scenario.route;
  if(scenario.id==='responder'){
    const request=await playwright.request.newContext();
    try {
      url=await responderLink(request,await signIn(request,'patient','user_patient_3'));
    } finally {await request.dispose();}
  }
  const { viewport,userAgent,isMobile,hasTouch,deviceScaleFactor }=info.project.use;
  const rows=[];
  for(let sample=0;sample<sampleCount;sample++){
    const context=await browser.newContext({baseURL:origin,viewport,userAgent,isMobile,hasTouch,deviceScaleFactor,
      serviceWorkers:'block',locale:'en-US',acceptDownloads:false});
    try {
      if(scenario.role) await applySession(context,await signIn(context.request,scenario.role));
      const page=await context.newPage();
      page.setDefaultTimeout(30_000);
      const audit=await observe(context,page);
      await page.goto(url,{waitUntil:'load',timeout:45_000}).catch(()=>{throw new Error('Fixed synthetic route did not load.');});
      await page.getByRole('heading',{name:scenario.heading,level:1}).first().waitFor();
      if(scenario.ready) await scenario.ready(page);
      await page.evaluate(()=>document.fonts.ready.then(()=>true));
      const readyMs=Math.round((await audit.read()).now);
      const launch=await audit.quiet();
      const transport=audit.transport();
      const geometry=diagnostic==='geometry'&&scenario.id==='patient-analytics-bp'
        ? await page.evaluate(()=>{
          const top=document.querySelector('main')?.getBoundingClientRect().top;
          if(top===undefined) throw new Error('Loaded patient main region was not found.');
          return ['patient-range-section','patient-bp-section','patient-lab-section','patient-comparison-section'].map(id=>{
            const box=document.querySelector('[data-testid="'+id+'"]')?.getBoundingClientRect();
            if(!box || box.height<=0) throw new Error('A maintained patient widget section is not visible.');
            return {section:id,height:Math.round(box.height),mainOffset:Math.round(box.top-top)};
          });
        })
        : undefined;
      const tapStart=(await audit.read()).now;
      await scenario.act(page);
      const after=await audit.read(tapStart);
      await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      const rendered=await audit.read(tapStart);
      const tap={settledMs:Math.round(after.now-tapStart),paintProxyMs:Math.round(rendered.now-tapStart),
        eventDelayMs:rendered.eventDelayMs,eventDurationMs:rendered.eventDurationMs};
      expect(launch.metrics.lcpMs,'Observed a real LCP candidate').not.toBeNull();
      expect(launch.metrics.tbtMs,'Observed FCP and supported long-task instrumentation').not.toBeNull();
      rows.push({readyMs,...launch,transport,tap,...(geometry?{geometry}:{})});
    } finally {await context.close();}
  }
  const summary={
    loadMs:compact(rows.map(row=>row.metrics.loadMs)),fcpMs:compact(rows.map(row=>row.metrics.fcpMs)),
    readyMs:compact(rows.map(row=>row.readyMs)),lcpMs:compact(rows.map(row=>row.metrics.lcpMs)),
    cls:compact(rows.map(row=>row.metrics.cls)),tbtMs:compact(rows.map(row=>row.metrics.tbtMs)),
    requests:compact(rows.map(row=>row.transport.requestCount)),transferBytes:compact(rows.map(row=>row.transport.bytes)),
    tapSettleMs:compact(rows.map(row=>row.tap.settledMs)),tapPaintProxyMs:compact(rows.map(row=>row.tap.paintProxyMs)),
    eventDelayMs:compact(rows.map(row=>row.tap.eventDelayMs)),eventDurationMs:compact(rows.map(row=>row.tap.eventDurationMs)),
  };
  await json(scenario.id,{phase,scenario:scenario.id,pathPattern:scenario.route,interaction:scenario.interaction,
    sampleCount:rows.length,viewport,timingProfile,browserVersion:browser.version(),rows,summary});
  console.log(scenario.id+': '+JSON.stringify({
    n:rows.length,lcp:summary.lcpMs.median,cls:summary.cls.median,tbt:summary.tbtMs.median,
    requests:summary.requests.median,bytes:summary.transferBytes.median,tap:summary.tapPaintProxyMs.median,
    eventDelay:summary.eventDelayMs.median,quiet:rows.filter(row=>row.quiet).length,
  }));
});

test('api-local: measure typical authorized response durations without artificial network throttling',async ({playwright})=>{
  const request=await playwright.request.newContext();
  const sessions=new Map<Role,Awaited<ReturnType<typeof signIn>>>();
  const results=[];
  try {
    for(const probe of probes){
      const session=sessions.get(probe.role) || await signIn(request,probe.role);
      sessions.set(probe.role,session);
      const durations:number[]=[];
      for(let i=-1;i<20;i++){
        const begin=performance.now();
        const response=await request.fetch(origin+probe.path,{method:probe.method||'GET',data:probe.data,maxRedirects:0,
          headers:{authorization:'Bearer '+session.token,'cache-control':'no-cache'}});
        const duration=Number((performance.now()-begin).toFixed(2));
        if(!response.ok()) throw new Error('Authorized local probe not completed: '+probe.label+' '+response.status());
        await response.dispose();
        if(i>=0)durations.push(duration);
      }
      results.push({label:probe.label,method:probe.method||'GET',path:probe.path,durations,ms:compact(durations)});
    }
  }finally {await request.dispose();}
  await json('api-local',{scope:'unthrottled local reverse-proxy preview; serial; one untimed warm-up per route; complete response; synthetic role grants',results});
  console.log('api-local: '+JSON.stringify(results.map(row=>({group:row.label,n:row.ms.n,p95Ms:row.ms.p95}))));
});

test('calibrate long-task observer and measure entry asset footprint',async ({browser},info)=>{
  const {viewport,userAgent,isMobile,hasTouch,deviceScaleFactor}=info.project.use;
  const context=await browser.newContext({viewport,userAgent,isMobile,hasTouch,deviceScaleFactor,serviceWorkers:'block'});
  try {
    const page=await context.newPage();
    const telemetry=await observe(context,page);
    await page.goto('data:text/html,<h1>Local observer calibration</h1>');
    await page.waitForFunction(()=>performance.getEntriesByName('first-contentful-paint').length>0);
    await page.evaluate(()=>new Promise<void>(resolve=>{
      setTimeout(()=>{const until=performance.now()+85;while(performance.now()<until){ /* explicit isolated calibration */ } resolve();},0);
    }));
    await page.waitForTimeout(100);
    const measurement=await telemetry.read();
    expect(measurement.longTaskCount).toBeGreaterThan(0);
    expect(measurement.tbtMs).toBeGreaterThan(20);
    const dist=join(root,'frontend','dist');
    const html=await readFile(join(dist,'index.html'),'utf8');
    const entryPaths=[...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map(row=>row[1]))];
    const jsAssets=new Map<string,Buffer>();
    async function load(path:string):Promise<Buffer>{
      const known=jsAssets.get(path);
      if(known) return known;
      if(!/^\/assets\/[\w.-]+\.js$/.test(path)) throw new Error('Entry contains an unexpected non-local static import.');
      const asset=await readFile(join(dist,path));
      jsAssets.set(path,asset);
      return asset;
    }
    // Old release snapshots lack a Vite manifest. Parse actual static imports
    // to use the same JS footprint definition before and after; do this after
    // all browser timings so the parser does not compete for CPU.
    const ts=await import('typescript');
    const visited=new Set<string>();
    async function visit(path:string){
      if(visited.has(path)) return;
      visited.add(path);
      const ast=ts.createSourceFile(path,(await load(path)).toString('utf8'),ts.ScriptTarget.Latest,false,ts.ScriptKind.JS);
      for(const statement of ast.statements){
        if(!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
        const link=statement.moduleSpecifier;
        if(!link || !ts.isStringLiteral(link)) continue;
        await visit(link.text.startsWith('/')?link.text:posix.join(posix.dirname(path),link.text));
      }
    }
    for(const path of entryPaths) await visit(path);
    const totals=(paths:string[])=>paths.reduce((sum,path)=>{
      const bytes=jsAssets.get(path)!;
      return {n:sum.n+1,bytes:sum.bytes+bytes.byteLength,gzipBytes:sum.gzipBytes+gzipSync(bytes).byteLength,
        gzip9Bytes:sum.gzip9Bytes+gzipSync(bytes,{level:9}).byteLength};
    },{n:0,bytes:0,gzipBytes:0,gzip9Bytes:0});
    const heavy=await Promise.all((await readdir(join(dist,'assets'))).filter(file=>/^charts.*\.js$/.test(file)).map(async file=>{
      const asset=await readFile(join(dist,'assets',file));
      return {bytes:asset.byteLength,gzipBytes:gzipSync(asset,{level:9}).byteLength};
    }));
    expect(entryPaths.length).toBeGreaterThan(0);
    const entryJs=totals(entryPaths), entryStaticJs=totals([...visited]);
    await json('calibration',{calibrationBusyTargetMs:85,measurement,entryJs,entryStaticJs,chartFiles:heavy});
    console.log('calibration: observed '+measurement.tbtMs+' ms excess long-task time; static-entry-gzip '+entryStaticJs.gzipBytes);
  }finally {await context.close();}
});
