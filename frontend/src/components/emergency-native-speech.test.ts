import { describe, expect, it } from 'vitest';
import { exactPublicQuickText, publicQuickAnswer } from './emergency-quick-text';
import { localEmergencyVoice, speechParts } from './emergency-native-speech';

const v=(lang:string,localService=true,isDefault=false) => ({lang,localService,default:isDefault} as SpeechSynthesisVoice);
describe('emergency native speech',() => {
  it('prefers on-device Egyptian Arabic, then an installed Arabic voice',() => {
    const egypt=v('ar_EG'), standard=v('ar-001',true,true);
    expect(localEmergencyVoice([v('ar-EG',false),standard,egypt],'ar')).toBe(egypt);
    expect(localEmergencyVoice([v('en-GB',true,true),standard],'ar')).toBe(standard);
    expect(localEmergencyVoice([v('ar-SA'),v('arz')],'ar')?.lang).toBe('arz');
    expect(localEmergencyVoice([v('ar-EG',false),v('en-EG')],'ar')).toBeUndefined();
  });
  it('selects an available local English default, never an unrelated language or remote',() => {
    const en=v('en-IN',true,true);
    expect(localEmergencyVoice([v('en-US',false,true),v('en-AU'),en],'en')).toBe(en);
    expect(localEmergencyVoice([v('en-US',false,true),v('ar-EG')],'en')).toBeUndefined();
  });
  it('says the ambulance number in separate digits without corrupting clinical values',() => {
    expect(speechParts('Call 123. The reading was 123.5.', 'en')).toEqual(['Call one, two, three.','The reading was 123.5.']);
    expect(speechParts('اتصل بالإسعاف (١٢٣) فورًا. القراءة ١٢٣٫٥.', 'ar'))
      .toEqual(['اتصل بالإسعاف (واحد، اتنين، تلاتة) فورًا.','القراءة ١٢٣٫٥.']);
    expect(speechParts('call 1234 and report 123 mg.','en')).toEqual(['call 1234 and report 123 mg.']);
  });
  it('keeps every word in order across manageable short speech chunks',() => {
    const txt='نص عربي للتجربة '.repeat(28).trim();
    const parts=speechParts(txt,'ar');
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every(x=>x.length<=180)).toBe(true);
    expect(parts.join(' ')).toBe(txt);
  });
  it('permits a language-only platform default for fixed public text, never patient facts or a modified public answer',() => {
    const official=publicQuickAnswer('collapse','ar')!;
    expect(exactPublicQuickText(official.text,'ar')).toBe(true);
    expect(exactPublicQuickText(official.text+' بيانات خاصة','ar')).toBe(false);
    expect(exactPublicQuickText(official.text,'en')).toBe(false);
    expect(publicQuickAnswer('blood-type','ar')).toBeUndefined();
    expect(publicQuickAnswer('unknown','en')).toBeUndefined();
  });
});
