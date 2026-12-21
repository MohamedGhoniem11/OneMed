import { createLocalStore } from "../src/store/local.store.js";
import { buildShowcase } from "./fixtures/showcase-dataset.mjs";
import { SHOWCASE_GENERATION, SHOWCASE_SEED_RUN_ID } from "./fixtures/showcase-version.mjs";

const labels = [
  ["Paper Sail Community Hospital","\u0645\u0633\u062a\u0634\u0641\u0649 \u0627\u0644\u0634\u0631\u0627\u0639 \u0627\u0644\u0648\u0631\u0642\u064a \u0627\u0644\u0645\u062c\u062a\u0645\u0639\u064a","Sail Quarter / \u062d\u064a \u0627\u0644\u0634\u0631\u0627\u0639 \u0627\u0644\u062a\u062f\u0631\u064a\u0628\u064a","OneMed Sporting Hospital","\u0645\u0633\u062a\u0634\u0641\u0649 \u0648\u0646 \u0645\u064a\u062f \u0633\u0628\u0648\u0631\u062a\u0646\u062c","Sporting / \u0633\u0628\u0648\u0631\u062a\u0646\u062c"],
  ["Mosaic Garden Hospital","\u0645\u0633\u062a\u0634\u0641\u0649 \u062d\u062f\u064a\u0642\u0629 \u0627\u0644\u0641\u0633\u064a\u0641\u0633\u0627\u0621","Mosaic Quarter / \u062d\u064a \u0627\u0644\u0641\u0633\u064a\u0641\u0633\u0627\u0621 \u0627\u0644\u062a\u062f\u0631\u064a\u0628\u064a","OneMed Pyramids Hospital","\u0645\u0633\u062a\u0634\u0641\u0649 \u0648\u0646 \u0645\u064a\u062f \u0627\u0644\u0647\u0631\u0645","Al Haram / \u0627\u0644\u0647\u0631\u0645"],
  ["Lantern Window Laboratory","\u0645\u0639\u0645\u0644 \u0646\u0627\u0641\u0630\u0629 \u0627\u0644\u0641\u0627\u0646\u0648\u0633","Lantern Court / \u0633\u0627\u062d\u0629 \u0627\u0644\u0641\u0627\u0646\u0648\u0633 \u0627\u0644\u062a\u062f\u0631\u064a\u0628\u064a\u0629","OneMed Sidi Gaber Lab","\u0645\u0639\u0645\u0644 \u0648\u0646 \u0645\u064a\u062f \u0633\u064a\u062f\u064a \u062c\u0627\u0628\u0631","Sidi Gaber / \u0633\u064a\u062f\u064a \u062c\u0627\u0628\u0631"],
  ["Lotus Sketch Laboratory","\u0645\u0639\u0645\u0644 \u0631\u0633\u0645\u0629 \u0627\u0644\u0644\u0648\u062a\u0633","Mosaic Quarter / \u062d\u064a \u0627\u0644\u0641\u0633\u064a\u0641\u0633\u0627\u0621 \u0627\u0644\u062a\u062f\u0631\u064a\u0628\u064a","OneMed Dokki Lab","\u0645\u0639\u0645\u0644 \u0648\u0646 \u0645\u064a\u062f \u0627\u0644\u062f\u0642\u064a","Dokki / \u0627\u0644\u062f\u0642\u064a"],
  ["Paper Quay Pharmacy","\u0635\u064a\u062f\u0644\u064a\u0629 \u0627\u0644\u0645\u0631\u0633\u0649 \u0627\u0644\u0648\u0631\u0642\u064a","Sail Quarter / \u062d\u064a \u0627\u0644\u0634\u0631\u0627\u0639 \u0627\u0644\u062a\u062f\u0631\u064a\u0628\u064a","OneMed Sporting Pharmacy","\u0635\u064a\u062f\u0644\u064a\u0629 \u0648\u0646 \u0645\u064a\u062f \u0633\u0628\u0648\u0631\u062a\u0646\u062c","Sporting / \u0633\u0628\u0648\u0631\u062a\u0646\u062c"],
  ["Seedling Court Pharmacy","\u0635\u064a\u062f\u0644\u064a\u0629 \u0633\u0627\u062d\u0629 \u0627\u0644\u0634\u062a\u0644\u0629","Lantern Court / \u0633\u0627\u062d\u0629 \u0627\u0644\u0641\u0627\u0646\u0648\u0633 \u0627\u0644\u062a\u062f\u0631\u064a\u0628\u064a\u0629","OneMed Sidi Gaber Pharmacy","\u0635\u064a\u062f\u0644\u064a\u0629 \u0648\u0646 \u0645\u064a\u062f \u0633\u064a\u062f\u064a \u062c\u0627\u0628\u0631","Sidi Gaber / \u0633\u064a\u062f\u064a \u062c\u0627\u0628\u0631"],
  ["Mosaic Bridge Pharmacy","\u0635\u064a\u062f\u0644\u064a\u0629 \u062c\u0633\u0631 \u0627\u0644\u0641\u0633\u064a\u0641\u0633\u0627\u0621","Mosaic Quarter / \u062d\u064a \u0627\u0644\u0641\u0633\u064a\u0641\u0633\u0627\u0621 \u0627\u0644\u062a\u062f\u0631\u064a\u0628\u064a","OneMed Al Haram Pharmacy","\u0635\u064a\u062f\u0644\u064a\u0629 \u0648\u0646 \u0645\u064a\u062f \u0627\u0644\u0647\u0631\u0645","Al Haram / \u0627\u0644\u0647\u0631\u0645"],
  ["Reed Window Pharmacy","\u0635\u064a\u062f\u0644\u064a\u0629 \u0646\u0627\u0641\u0630\u0629 \u0627\u0644\u0642\u0635\u0628","Reed Court / \u0641\u0646\u0627\u0621 \u0627\u0644\u0642\u0635\u0628","OneMed Smouha Pharmacy","\u0635\u064a\u062f\u0644\u064a\u0629 \u0648\u0646 \u0645\u064a\u062f \u0633\u0645\u0648\u062d\u0629","Smouha / \u0633\u0645\u0648\u062d\u0629"]
];
// A small, exact-match migration for the dedicated v4 local workspace. It
// must run under the launcher's exclusive lease before the application starts.
const previous = new Map(labels.flatMap(row => row.slice(3).map((label,i) => [label,row[i]])));
const rules = {
  institutions: {fields:["name","nameEn","nameAr","address"], refs:["organizationType","licenseNumber"]},
  pharmacies: {fields:["name","nameEn","nameAr","address"], refs:["organizationType","licenseNumber"]},
  doctors: {fields:["clinicName","clinicAddress"], refs:["uid","institutionId"]},
  consents: {fields:["granteeName"], refs:["patientId","granteeType","granteeId"]},
  prescriptions: {fields:["pharmacyName"], refs:["patientId","pharmacyId"]},
  staffRegistrationRequests: {fields:["organizationName"], refs:["email","organizationId"]},
};

function fieldsToRefresh(current, target, fields) {
  const updates = {};
  for (const field of fields) {
    if (previous.has(target[field]) && current[field] === previous.get(target[field])) {
      updates[field] = target[field];
    }
  }
  return updates;
}

export function refreshSeededLabel(collection, current, target) {
  const rule = rules[collection];
  if (!rule || !current || current.fixtureGeneration !== SHOWCASE_GENERATION ||
      !rule.refs.every(field => current[field] === target[field])) return null;
  const updates = fieldsToRefresh(current, target, rule.fields);
  if (collection === "staffRegistrationRequests" && target.facility?.licenseNumber &&
      current.facility?.licenseNumber === target.facility.licenseNumber) {
    const facility = fieldsToRefresh(current.facility, target.facility, ["name","nameEn","nameAr","address"]);
    if (Object.keys(facility).length) updates.facility = {...current.facility,...facility};
  }
  return Object.keys(updates).length ? updates : null;
}

export async function refreshShowcaseLabels(dataDir) {
  const store = createLocalStore({dataDir});
  const seed = await store.get("seedRuns", SHOWCASE_SEED_RUN_ID);
  if (seed?.generation !== SHOWCASE_GENERATION || !/^\d{4}-\d{2}-\d{2}$/.test(seed.asOf)) {
    throw Error("The managed showcase database could not be verified. No labels were changed.");
  }
  if (seed.facilityLabelRevision === 1) return 0;
  const {rows} = buildShowcase(new Date(Date.parse(seed.asOf) + 86400000));
  const pending = [];
  for (const [collection,id,target] of rows) {
    if (rules[collection] && refreshSeededLabel(collection, await store.get(collection,id), target)) {
      pending.push([collection,id,target]);
    }
  }
  await store.patchTogether([["seedRuns",SHOWCASE_SEED_RUN_ID], ...pending.map(([collection,id])=>[collection,id])],
    (marker,...docs) => {
      if (marker?.generation !== SHOWCASE_GENERATION || marker.asOf !== seed.asOf) throw Error("Showcase ownership changed.");
      if (marker.facilityLabelRevision === 1) return [];
      return [{facilityLabelRevision:1}, ...docs.map((doc,i) => refreshSeededLabel(pending[i][0],doc,pending[i][2]))];
    });
  return pending.length;
}
