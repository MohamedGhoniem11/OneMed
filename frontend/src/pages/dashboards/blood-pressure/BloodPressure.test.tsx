import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BloodPressure } from './BloodPressure';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language:'en' } }) }));

const records = [
  { id:'source-1', date:'2026-01-01T00:00:00Z', values:[
    { name:'systolic', value:132, unit:'mm Hg', referenceLow:null, referenceHigh:null }, { name:'diastolic', value:82, unit:'mm Hg', referenceLow:null, referenceHigh:null },
  ]},
  { id:'source-2', date:'2026-02-01T00:00:00Z', values:[
    { name:'systolic', value:117, unit:'mm Hg', referenceLow:null, referenceHigh:null },
  ]},
  { id:'source-3', date:'2026-03-01T00:00:00Z', values:[
    { name:'systolic', value:120, unit:'mm Hg', referenceLow:null, referenceHigh:null }, { name:'diastolic', value:72, unit:'mm Hg', referenceLow:null, referenceHigh:null },
  ]},
];

describe('lightweight blood-pressure presentation',()=>{
  let host:HTMLElement;
  let root:ReturnType<typeof createRoot>;
  const button = (text:string) => [...host.querySelectorAll('button')].find(node=>node.textContent===text)!;
  beforeEach(()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host=document.createElement('div');
    document.body.append(host);
    root=createRoot(host);
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});

  it('keeps observed points, gaps, mm Hg values and explicit source drill-down',async()=>{
    const open=vi.fn();
    await act(async()=>root.render(<BloodPressure records={records} adult showRanges onOpenRecord={open}/>));
    expect(host.querySelectorAll('.care-bp-systolic circle')).toHaveLength(3);
    expect(host.querySelectorAll('.care-bp-diastolic circle')).toHaveLength(2);
    expect(host.querySelector('.care-bp-diastolic path')?.getAttribute('d')?.match(/M/g)).toHaveLength(2);
    expect(host.querySelector('.care-bp-reading dl')?.textContent).toContain('120 mm Hg');
    const select=host.querySelector<HTMLSelectElement>('.care-bp-read-select select')!;
    await act(async()=>{select.value='0';select.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(host.querySelector('.care-bp-reading dl')?.textContent).toContain('132 mm Hg');
    expect(host.querySelector('.care-bp-reading dl')?.textContent).toContain('82 mm Hg');
    await act(async()=>button('View source record').click());
    expect(open).toHaveBeenCalledWith('source-1');
    await act(async()=>button('View as table').click());
    expect(host.querySelectorAll('table tbody tr')).toHaveLength(3);
    expect(host.querySelector('table')?.textContent).toContain('Stage 1 range');
    expect(host.querySelector('table')?.textContent).toContain('Not recorded or not classifiable');
  });

  it('does not show adult ranges in the plot or table for unknown age',async()=>{
    await act(async()=>root.render(<BloodPressure records={records} adult={false} showRanges/>));
    expect(host.querySelectorAll('.care-bp-svg rect')).toHaveLength(0);
    expect(host.querySelector('.care-bp-lens')).toBeNull();
    expect(host.textContent).toContain('Adult reference bands are not applied');
    await act(async()=>button('View as table').click());
    expect(host.querySelector('thead')?.textContent).not.toContain('Adult reference category');
  });
});
