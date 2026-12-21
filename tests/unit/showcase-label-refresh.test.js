import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { createLocalStore } from "../../src/store/local.store.js";
import { refreshSeededLabel, refreshShowcaseLabels } from "../../scripts/showcase-label-refresh.mjs";
import { buildShowcase } from "../../scripts/fixtures/showcase-dataset.mjs";
import { SHOWCASE_GENERATION, SHOWCASE_SEED_RUN_ID } from "../../scripts/fixtures/showcase-version.mjs";

const showcase=buildShowcase(new Date("2026-12-22T00:00:00Z"));
const [kind,id,target]=showcase.rows.find(([, rowId])=>rowId==="sc2_hospital_garden");

it("returns exact matching old labels only, never rewriting an unknown tenant or an edited address",()=>{
  const current={...target,name:"Mosaic Garden Hospital",nameEn:"Custom English Name",address:"Custom address"};
  expect(refreshSeededLabel(kind,current,target)).toEqual({name:"OneMed Pyramids Hospital"});
  expect(refreshSeededLabel(kind,{...current,fixtureGeneration:"different"},target)).toBeNull();
  expect(refreshSeededLabel(kind,{...current,licenseNumber:"another-clinic"},target)).toBeNull();
});

it("updates an owned synthetic store once while preserving edited fields and unrelated rows",async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),"fixture-label-test-"));
  try {
    const store=createLocalStore({dataDir:dir});
    await expect(refreshShowcaseLabels(dir)).rejects.toThrow(/could not be verified/);
    await store.set("seedRuns",SHOWCASE_SEED_RUN_ID,{generation:SHOWCASE_GENERATION,asOf:showcase.asOf});
    await store.set(kind,id,{...target,name:"Mosaic Garden Hospital",address:"Custom address"});
    await store.set(kind,"other",{...target,name:"Mosaic Garden Hospital"});
    expect(await refreshShowcaseLabels(dir)).toBe(1);
    let reloaded=createLocalStore({dataDir:dir});
    expect(await reloaded.get(kind,id)).toMatchObject({name:"OneMed Pyramids Hospital",address:"Custom address"});
    expect(await reloaded.get(kind,"other")).toMatchObject({name:"Mosaic Garden Hospital"});
    await reloaded.update(kind,id,{name:"Mosaic Garden Hospital"});
    expect(await refreshShowcaseLabels(dir)).toBe(0);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
