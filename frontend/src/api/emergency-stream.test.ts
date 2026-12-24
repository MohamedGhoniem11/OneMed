import { afterEach, describe, expect, it, vi } from 'vitest';
import { emergencyChatStream, readEmergencyStream } from './emergency-stream';

const nd = 'application/x-ndjson; charset=utf-8';
const jsonLines = (...frames: unknown[]) => frames.map(f => JSON.stringify(f)).join('\n') + '\n';
const chunk = (text: string) => ({type:'chunk',text});
const done = (text: string) => ({type:'done',answer:{text,scope:'first_aid',language:'ar'}});
const body = (s: string) => new Response(s,{headers:{'Content-Type':nd}});

describe('anonymous emergency stream transport',() => {
  afterEach(() => vi.unstubAllGlobals());
  it('decodes Arabic, mixed text and partial NDJSON records split across individual UTF-8 bytes',async () => {
    const segments = ['اتصل ','بـ١٢٣\n1. ','OK'];
    const source = new TextEncoder().encode(jsonLines({type:'status',stage:'checking'},...segments.map(chunk),done(segments.join(''))));
    const stream = new ReadableStream<Uint8Array>({start(c) {for(const b of source) c.enqueue(Uint8Array.of(b)); c.close();}});
    const seen: string[] = [];
    const result = await readEmergencyStream(new Response(stream,{headers:{'Content-Type':nd}}),s => seen.push(s));
    expect(seen).toEqual(segments);
    expect(result).toMatchObject({text:segments.join(''),language:'ar'});
  });
  it('round-trips only an opaque server continuation, separate from displayable text',async () => {
    const serverHandle = 'v1.Abc-def_Ghi.123';
    const first = await readEmergencyStream(body(jsonLines({type:'done',answer:{text:'Act now.',continuationId:serverHandle}})),() => {});
    const send = vi.fn().mockResolvedValue(body(jsonLines(done('Second turn')))); vi.stubGlobal('fetch',send);
    await emergencyChatStream('fixture','He stopped breathing','en',{signal:new AbortController().signal,continuationId:first.continuationId,onChunk:() => {}});
    expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({message:'He stopped breathing',language:'en',continuationId:serverHandle});
    expect(first.text).not.toContain(serverHandle);
  });
  it.each(['', 'invalid handle', 'x'.repeat(24001), 9])('rejects malformed continuation metadata',async bad => {
    await expect(readEmergencyStream(body(jsonLines({type:'done',answer:{text:'Fixture',continuationId:bad}})),() => {})).rejects.toMatchObject({status:502});
  });
  it('accepts a single bounded transient dispatcher notice before the text, never putting it in the finished answer',async () => {
    const notices = vi.fn(), chunks = vi.fn();
    const reply = await readEmergencyStream(body(jsonLines({type:'status',stage:'checking',immediate:'Fixture urgent notice',language:'en'},chunk('Ready'),done('Ready'))),chunks,notices);
    expect(notices).toHaveBeenCalledWith({text:'Fixture urgent notice',language:'en'});
    expect(chunks.mock.calls).toEqual([['Ready']]);
    expect(JSON.stringify(reply)).not.toContain('notice');
    await expect(readEmergencyStream(body(jsonLines({type:'status',stage:'checking',immediate:'X'.repeat(601)},done('x'))),chunks)).rejects.toMatchObject({status:502});
  });
  it.each([
    ['missing terminal frame',jsonLines(chunk('one instruction'))],
    ['unrecognized event',jsonLines({type:'debug',text:'hidden log'},done('x'))],
    ['duplicate terminal',jsonLines(done('x'),done('y'))],
    ['malformed','{"type":\n'],
    ['oversized answer',jsonLines(done('X'.repeat(16385)))],
    ['unvalidated speech URL',jsonLines({type:'audio',url:'https://other.invalid/a'},done('x'))],
  ])('fails closed on %s',async (_,data) => {
    await expect(readEmergencyStream(body(data),() => {})).rejects.toMatchObject({status:502});
  });
  it.each([401,403,404,409,410,429,503])('preserves a non-leaking access/retry status %i',async status => {
    const error = {type:'error',status,retryable:status >= 429,message:'private internal debug data'};
    await expect(readEmergencyStream(body(jsonLines(error)),() => {})).rejects.toMatchObject({
      status,retryable:status >= 429,message:'The first-aid response was not completed.',
    });
  });
  it('refuses JSON, HTML and missing payloads instead of rendering raw gateway errors',async () => {
    await expect(readEmergencyStream(new Response('<b>gateway</b>',{headers:{'Content-Type':'text/html'}}),() => {})).rejects.toMatchObject({status:502});
    await expect(readEmergencyStream(new Response(null,{status:410}),() => {})).rejects.toMatchObject({status:410});
  });
  it('posts only the current message and locale for a new conversation; never sends authentication, referrer or a browser transcript',async () => {
    const send = vi.fn().mockResolvedValue(body(jsonLines(done('synthetic')))); vi.stubGlobal('fetch',send);
    await emergencyChatStream('inert/fixture','بعدين؟','ar',{signal:new AbortController().signal,onChunk:() => {}});
    const [url,opts] = send.mock.calls[0];
    expect(url).toContain('/emergency/inert%2Ffixture/chat/stream');
    expect(opts).toMatchObject({cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
    expect(JSON.parse(opts.body)).toEqual({message:'بعدين؟',language:'ar'});
    expect(Object.keys(opts.headers).sort()).toEqual(['Accept','Content-Type']);
  });
});
