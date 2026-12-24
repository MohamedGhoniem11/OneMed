import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmergencySpeechButton, useEmergencySpeech } from './EmergencySpeech';
function Button() {
  const audio=useEmergencySpeech();
  return <EmergencySpeechButton id="fixture" kind="answer" language="ar" text="بيانات تجريبية" scope="emergency_profile" audio={audio}/>;
}
type V={lang:string;localService:boolean};
describe('native speech controls with late mobile voice enumeration',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(async()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.useFakeTimers();
    host=document.createElement('div'); document.body.append(host); root=createRoot(host);
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();vi.unstubAllGlobals();});
  async function setup(voices:V[]) {
    class U { constructor(public text:string){} }
    const synth=Object.assign(new EventTarget(),{getVoices:()=>voices,speak:vi.fn(),cancel:vi.fn()});
    vi.stubGlobal('speechSynthesis',synth);vi.stubGlobal('SpeechSynthesisUtterance',U);
    await act(async()=>root.render(<Button/>));
    const click=()=>act(async()=>host.querySelector('button')!.click());
    return {synth,click};
  }
  it('waits for Arabic to load even if English appeared first',async()=>{
    const voices:V[]=[{lang:'en-US',localService:true}];
    const {synth,click}=await setup(voices);
    await click();expect(synth.speak).not.toHaveBeenCalled();
    voices.push({lang:'ar-EG',localService:true});
    await act(async()=>synth.dispatchEvent(new Event('voiceschanged')));
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(synth.speak.mock.calls[0][0]).toMatchObject({lang:'ar-EG',voice:voices[1]});
    await click();expect(synth.cancel).toHaveBeenCalledTimes(1);
  });
  it('never speaks a waiting private answer after stop',async()=>{
    const voices:V[]=[];
    const {synth,click}=await setup(voices);
    await click();await click();
    voices.push({lang:'ar-EG',localService:true});
    await act(async()=>{synth.dispatchEvent(new Event('voiceschanged'));vi.advanceTimersByTime(3000);});
    expect(synth.speak).not.toHaveBeenCalled();
  });
  it('keeps instructions readable and offers device settings after an empty voice list times out',async()=>{
    const {synth,click}=await setup([]);
    await click();await act(async()=>vi.advanceTimersByTime(2600));
    expect(synth.speak).not.toHaveBeenCalled();
    expect(host.querySelector('[role=status]')?.textContent).toContain('لا يوجد صوت عربي محلي متاح');
    expect(host.querySelector('details summary')?.textContent).toContain('إعداد صوت الموبايل');
  });
});
