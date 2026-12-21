// Read-only description of deterministic paths in the old, cloud-capable seed.
// This is source provenance, NOT evidence that these paths in any project are fixtures.
export const legacySource = "089776b69000e80fef32c45046cb2266a640880b:scripts/seed.mjs";

export function legacyCandidatePaths() {
  const seq = (stem, count) => Array.from({ length: count }, (_, i) => stem + (i + 1));
  const patients = seq("user_patient_", 6);
  const doctors = ["user_doctor_1", "user_doctor_2"];
  const labAndHospital = ["inst_alexandria_lab", "inst_alexandria_main"];
  const uids = [...patients, ...doctors, "user_lab_staff", "user_pharmacy", "user_hospital_admin", "user_admin"];
  // Reproduce the finite source lists. Do not query by prefixes or by patient membership.
  const fixed = {
    users: uids, patients, doctors,
    institutions: [...labAndHospital, "inst_nasr_clinic", "inst_nile_diagnostics", "inst_damia_hospital"],
    pharmacies: ["pharm_medica", "pharm_city", "pharm_nile"],
    prescriptions: ["rx_demo_1", "rx_syn_2", "rx_syn_3", "rx_syn_4", "rx_demo_fulfilled"],
    records: ["rec_lab_1", "rec_vital_1", "rec_lab_2", ...seq("rec_syn_hba1c_", 6),
      ...seq("rec_syn_vital_", 6), "rec_syn_lipid_1", "rec_syn_cbc_1", "rec_syn_cbc_2",
      "rec_syn_thyroid_1", "rec_syn_review_1", "rec_syn_imaging_1", "rec_syn_visit_1", "rec_syn_note_1"],
    consents: ["consent_demo_1", "consent_demo_2",
      ...patients.flatMap(patient => [...doctors, ...labAndHospital].map(grantee => `consent_syn_${patient}_${grantee}`))],
    notifications: ["demo_notification_1", ...seq("syn_notif_", 4)],
    conversations: ["syn_conv_1", "syn_conv_2"],
    messages: seq("syn_msg_", 3),
    guidelineChunks: ["kb_cpr_adult", "kb_seizure", "kb_anaphylaxis",
      "kb_cpr_adult_ar", "kb_seizure_ar", "kb_anaphylaxis_ar"],
  };
  return Object.entries(fixed).flatMap(([group, ids]) => ids.map(id => `${group}/${id}`));
}
