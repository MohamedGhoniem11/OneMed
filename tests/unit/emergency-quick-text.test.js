import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { publicFirstAidPreset } from '../../src/services/public-first-aid.js';

const pack=JSON.parse(readFileSync(new URL('../../frontend/src/data/emergency-quick-text.json',import.meta.url),'utf8'));
describe('public-only emergency offline quick answers',() => {
  it('contains only the seven approved source-backed questions in each language',() => {
    const keys=['collapse','seizure','allergy','choking','bleeding','burn','nosebleed'];
    expect(pack.map(x=>[x.key,x.language])).toEqual(keys.flatMap(key=>['ar','en'].map(language=>[key,language])));
    for (const {key,language,...rest} of pack) {
      const answer=publicFirstAidPreset(key,language,'123');
      expect(answer.contentBasis).toBe('public_first_aid_reference');
      expect(rest).toEqual({text:answer.text,sources:answer.sources});
    }
  });
});
