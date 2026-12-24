import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const origin = 'https://onemed.example.com';
function load(cacheControl = '') {
  const listeners = new Map();
  const writes = [];
  const response = { ok:true, type:'basic', headers:{ get:()=>cacheControl }, clone:()=>({}) };
  const cache = { match:async()=>null, put:async request=>writes.push(typeof request === 'string' ? request : request.url) };
  vm.runInNewContext(code, {
    self:{ location:{origin}, skipWaiting:()=>Promise.resolve(), addEventListener:(name, handler)=>listeners.set(name,handler) },
    caches:{ open:async()=>cache }, fetch:async()=>response, URL,
  });
  function request(path, method='GET') {
    let result;
    listeners.get('fetch')({ request:{url:new URL(path, origin).href,method}, respondWith:value=>{ result=value; } });
    return result;
  }
  function install() {
    let result;
    listeners.get('install')({waitUntil:value=>{ result=value; }});
    return result;
  }
  return {request,install,writes,response};
}
test('offline shell never intercepts authenticated, capability, query-bearing or external requests',()=>{
  const {request,writes}=load();
  for(const route of ['/app/patient/records?record=fixture','/app/pharmacy','/api/records','/api',
    '/emergency/fixture','/emergency-audio/legacy.mp3','/nfc/fixture','/qr/fixture','/f/fixture','/accept-invite','/reset-password',
    '/assets/index-AB12CD34.js?ignored=fixture','https://other.example.com/index.html']){
    assert.equal(request(route),undefined,route);
  }
  assert.equal(request('/index.html','POST'),undefined);
  assert.deepEqual(writes,[]);
});
test('only recognized public shell, hashed bundle and font files are cached',async()=>{
  const {request,writes,response}=load();
  for(const route of ['/','/assets/index-AB12CD34.js','/fonts/IBMPlexSansArabic-Regular.woff2']){
    assert.equal(await request(route),response);
  }
  assert.deepEqual(writes,[origin+'/',origin+'/assets/index-AB12CD34.js',origin+'/fonts/IBMPlexSansArabic-Regular.woff2']);
});
test('does not cache a private or no-store response even on an allowlisted path',async()=>{
  for(const directives of ['private, max-age=60','no-store']){
    const {request,writes,response}=load(directives);
    assert.equal(await request('/index.html'),response);
    assert.deepEqual(writes,[]);
  }
});
test('installation also respects no-store instead of prefilling that response',async()=>{
  const {install,writes}=load('no-store');
  await install();
  assert.deepEqual(writes,[]);
});
