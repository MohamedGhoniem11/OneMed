/** Print a current TOTP code for a seeded local staff account. No secrets are logged. */
import { env } from "../src/config/env.js";
import { getStore } from "../src/store/index.js";
import { generate } from "otplib";

if (env.isProduction || env.persistence !== "local" || env.authProvider !== "local" || !env.mfaEnabled) {
  console.error("This command is available only for an explicitly MFA-enabled local demo.");
  process.exit(1);
}

const uid = process.argv[2];
if (!uid) {
  console.error("Usage: npm run mfa -- <uid>   (e.g. npm run mfa -- user_doctor_1)");
  process.exit(1);
}
const record = await getStore().get("userMfa", uid);
if (!record?.enabled || !record.secret) {
  console.error(`No enabled MFA record for ${uid}. Use only the matching, isolated MFA regression fixture.`);
  process.exit(1);
}
console.log(await generate({ secret: record.secret }));
