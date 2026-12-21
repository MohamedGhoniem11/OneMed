const marker = "demo8_first_staff_invite_v1";
const organizationId = "inst_alexandria_main";
const issuerId = "user_hospital_admin";
const recipientEmail = "pending.training.doctor@example.com";

/** A genuinely pending synthetic invitation, with ordinary protected issuance and no delivery. */
export async function seedAdminInvitation(store, idp) {
  if (store.kind !== "local" || idp.kind !== "local") throw new Error("Synthetic invitations require local mode");
  if (await store.get("seedRuns", marker)) return 0;
  const matches = await store.query("accountInvites", {
    where: [{ field: "organizationId", op: "==", value: organizationId },
      { field: "recipientEmail", op: "==", value: recipientEmail }], limit: 1,
  });
  // If issuance succeeded before the marker was written, or a user already supplied a
  // fixture invitation/account, never replace, rotate or disclose that credential.
  if (matches.items.length || await idp.getUserByEmail(recipientEmail)) return 0;
  const [issuer, organization] = await Promise.all([
    store.get("users", issuerId), store.get("institutions", organizationId),
  ]);
  if (issuer?.role !== "hospital_admin" || issuer.status !== "active" || issuer.institutionId !== organizationId
      || organization?.organizationStatus !== "active" || organization.permissionFlags?.inviteDoctors !== true) return 0;
  const { issueStaffInvite } = await import("../src/services/admin-accounts.service.js");
  // Raw invitation output is discarded immediately. This seed never contacts a mail adapter.
  await issueStaffInvite({ actor: { uid: issuerId }, organizationId, role: "doctor",
    name: "Training Doctor Invitation", email: recipientEmail,
    doctorProfile: { departmentId: "demo8_dept_alx_1", specialty: "Internal Medicine", licenseNumber: "DEMO8-DOC-ALX-PENDING" },
  });
  await store.set("seedRuns", marker, { seeded: true });
  return 1;
}
