import { createHash } from "node:crypto";
import { env } from "../config/env.js";
import { getFirebaseApp } from "../config/firebase.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { DEVICE_PUSH, devicePushView, readDevicePush } from "./integration-permissions.service.js";

const COLLECTION = "deviceTokens";
// Lock screens and provider payloads never receive clinical notification content.
const GENERIC = { title: "OneMed", body: "Open OneMed to see your updates." };
const skipped = () => ({ delivered: 0, configured: false });

export async function registerToken(userId, token, platform = "web", store = getStore()) {
  if (typeof token !== "string" || token.length === 0 || token.length > 4096 || /\s/.test(token) ||
      !["web", "ios", "android"].includes(platform)) throw httpError(400, "Invalid device registration");
  // A shared device belongs only to its latest registration; signing into a
  // second account must not leave both accounts addressing the same token.
  const id = createHash("sha256").update(token).digest("hex");
  const at = new Date();
  await store.patchTogether([DEVICE_PUSH, [COLLECTION, id]], (policy, previous) => {
    const permission = devicePushView(policy);
    if (!permission.allowed) throw httpError(403, "Device notifications are not allowed");
    return [null, { userId, token, platform, pushRevision: permission.revision,
      createdAt: previous?.userId === userId ? previous.createdAt ?? at : at, updatedAt: at }];
  });
  return { registered: true };
}

async function deliverFirebase(messages) {
  if (env.hasEmulator || env.persistence !== "firestore" || env.authProvider !== "firebase" ||
      !env.firebaseProjectId || !(env.hasServiceAccountFile || env.hasInlineServiceAccount)) return skipped();
  const { getMessaging } = await import("firebase-admin/messaging");
  const result = await getMessaging(getFirebaseApp()).sendEach(messages);
  return { delivered: result.successCount, failed: result.failureCount, configured: true };
}

export async function sendToUser(userId, { store = getStore(), deliver = deliverFirebase } = {}) {
  try {
    const permission = await readDevicePush(store);
    if (!permission.allowed) return skipped();
    const { items } = await store.query(COLLECTION, { where: [
      { field: "userId", op: "==", value: userId },
      { field: "pushRevision", op: "==", value: permission.revision },
    ], limit: 100 });
    if (!items.length) return skipped();
    // A pause during token lookup must not dispatch; previously registered
    // devices must enroll again after re-enabling. Already handed-off alerts cannot be recalled.
    const current = await readDevicePush(store);
    if (!current.allowed || current.revision !== permission.revision) return skipped();
    return await deliver(items.map(({ token }) => ({ token, notification: { ...GENERIC } })));
  } catch {
    // Provider, store, malformed policy: fail closed while in-app delivery continues.
    return skipped();
  }
}
