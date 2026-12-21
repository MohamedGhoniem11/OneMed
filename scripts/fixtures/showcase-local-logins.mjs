// Public sign-ins for the isolated loopback showcase only. Never import this
// module into the browser, the scenario builder, or configured provisioning.
import { PATIENTS, STAFF } from "./showcase-people.mjs";

const people = new Map([...PATIENTS, ...STAFF].map(person => [person.slug, person]));
const localPassphrases = {
  nouran: "RiverFig!47Stone",
  farida: "Mosaic!Cedar84Linen",
  mazen: "Quince72!BlueGlass",
  reem: "Copper!Tulip63Rain",
  hala: "AmberSail!58Mint",
  tarek: "Linen!Palm93Harbor",
};

export const SHOWCASE_LOGINS = Object.freeze(Object.entries(localPassphrases).map(([slug, password]) => {
  const { uid, role, name, email } = people.get(slug);
  return Object.freeze({ uid, role, name, email, password });
}));
