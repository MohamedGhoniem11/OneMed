import request from "supertest";
import { expect } from "vitest";
import app from "../../src/app.js";
import { getIdp } from "../../src/auth/index.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

export const api = request(app);
export const bearer = (token) => ({ Authorization: "Bearer " + token });
export const credential = "Synthetic!Plan08-old";
export const nextCredential = "Synthetic!Plan08-new";

export async function fixtureAccount(id, role, options = {}) {
  const { withPassword = false, ...fields } = options;
  const account = {
    id, uid: id, role, email: id + "@example.com",
    name: "Synthetic " + id, status: "active", createdAt: new Date(), ...fields,
  };
  if (withPassword) await getIdp().createUser({
    uid: id, email: account.email, password: credential, displayName: account.name,
  });
  await getStore().set("users", id, account);
  return account;
}

export async function fixtureSession(account) {
  return (await createSession(account, { mfa: true })).accessToken;
}

export function login(account, password = credential) {
  return api.post("/api/auth/login").send({ email: account.email, password });
}

export async function fixtureHospital(id, name) {
  const org = {
    id, name, type: "hospital", organizationType: "hospital", organizationStatus: "active",
    active: true, verified: true, city: "Synthetic City", address: "Synthetic Street 1",
    permissionFlags: { manageStaff: true, inviteDoctors: true, manageDepartments: true },
    limits: { maxDoctors: 20, maxStaff: 12 },
    createdAt: new Date(),
  };
  await getStore().set("institutions", id, org);
  return org;
}

export function receiptToken(receipt) {
  const localOrigin = "http://localhost:4173";
  expect(URL.canParse(receipt?.acceptPath, localOrigin), "One-time link is navigable").toBe(true);
  const link = new URL(receipt.acceptPath, localOrigin);
  const value = new URLSearchParams(link.hash.slice(1)).get("token");
  expect(link.origin === localOrigin && !link.search && Boolean(value) && !Object.hasOwn(receipt, "token"), "Bearer is only in app-side fragment").toBe(true);
  return value;
}

export function assertNoStore(response) {
  expect(response.headers["cache-control"]).toMatch(/no-store/i);
}
