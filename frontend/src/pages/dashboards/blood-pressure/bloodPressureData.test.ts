import { describe, expect, it } from 'vitest';
import { ADULT_BP_REFERENCE, adultBpCategory, bloodPressureReadings, bpBands } from './bloodPressureData';

describe('adult blood-pressure reference', () => {
  it('classifies boundary readings by the higher applicable band and recognizes very high values', () => {
    expect(adultBpCategory(119,79)).toBe('normal');
    expect(adultBpCategory(120,79)).toBe('elevated');
    expect(adultBpCategory(129,80)).toBe('stage1');
    expect(adultBpCategory(130,79)).toBe('stage1');
    expect(adultBpCategory(119,90)).toBe('stage2');
    expect(adultBpCategory(140,79)).toBe('stage2');
    expect(adultBpCategory(180,120)).toBe('stage2');
    expect(adultBpCategory(181,null)).toBe('veryHigh');
    expect(adultBpCategory(119,121)).toBe('veryHigh');
    expect(adultBpCategory(135,null)).toBeNull();
    expect(adultBpCategory(0,70)).toBeNull();
    expect(ADULT_BP_REFERENCE.url).toContain('professional.heart.org');
  });

  it('does not join half-readings across records or use ambiguous, guessed or incompatible values', () => {
    const date = '2026-12-06T12:00:00Z';
    const records = [
      {id:'fixture-a', date, values:[{name:'Systolic',value:127,unit:'mm Hg'}]},
      {id:'fixture-b', date, values:[{name:'Diastolic BP',value:78,unit:'mmHg'}]},
      {id:'fixture-c', date, values:[{name:'Systolic',value:121,unit:'mm[Hg]'},
        {name:'SBP',value:130,unit:'mmHg'},{name:'Diastolic',value:75,unit:'mmHg'}]},
      {id:'fixture-d', date, values:[{name:'Systolic',value:17,unit:'kPa'},{name:'Diastolic',value:77,unit:''}]},
    ];
    expect(bloodPressureReadings(records)).toEqual([
      {recordId:'fixture-a',at:Date.parse(date),systolic:127,diastolic:null},
      {recordId:'fixture-b',at:Date.parse(date),systolic:null,diastolic:78},
      {recordId:'fixture-c',at:Date.parse(date),systolic:null,diastolic:75},
    ]);
  });

  it('uses distinct systolic and diastolic axes without giving diastolic an elevated-only interval', () => {
    expect(bpBands('systolic', 60, 160).map(b => b.key)).toEqual(['normal','elevated','stage1','stage2']);
    expect(bpBands('diastolic', 60, 160)).toEqual([
      {key:'normal',start:60,stop:80},{key:'stage1',start:80,stop:90},
      {key:'stage2',start:90,stop:120},{key:'veryHigh',start:120,stop:160},
    ]);
  });
});
