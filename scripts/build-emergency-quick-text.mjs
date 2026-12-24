// Offline only. This snapshot is public education, never card data or an AI answer.
import { readFile, writeFile } from 'node:fs/promises';
import { publicFirstAidPreset } from '../src/services/public-first-aid.js';

const file = new URL('../frontend/src/data/emergency-quick-text.json',import.meta.url);
const keys = ['collapse','seizure','allergy','choking','bleeding','burn','nosebleed'];
const cards = keys.flatMap(key => ['ar','en'].map(language => {
  const row = publicFirstAidPreset(key,language,'123');
  if (row?.contentBasis !== 'public_first_aid_reference' || !row.text || !Array.isArray(row.sources)) {
    throw new Error('Missing public first-aid reference: '+key+'/'+language);
  }
  return {key,language,text:row.text,sources:row.sources};
}));
const output = JSON.stringify(cards,null,2)+'\n';
if (process.argv[2] === '--write') await writeFile(file,output,'utf8');
else if (output !== (await readFile(file,'utf8')).replace(/\r\n/g,'\n')) throw new Error('Run node scripts/build-emergency-quick-text.mjs --write after editing a public preset.');
console.log('14 bilingual public quick texts matched; no speech assets or external requests.');
