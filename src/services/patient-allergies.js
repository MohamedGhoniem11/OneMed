// String labels are the long-standing patient-editable emergency list.
// Existing structured findings have separate provenance; never reinterpret
// their shape as evidence that a clinician verified them.
export const editableAllergies = value => Array.isArray(value)
  ? value.filter(item => typeof item === "string")
  : [];

export function preserveRecordedAllergies(current, labels) {
  const recorded = Array.isArray(current)
    ? current.filter(item => item && typeof item === "object" && !Array.isArray(item)) : [];
  const clean = editableAllergies(labels).map(value => value.normalize("NFC").replace(/\p{C}/gu, "").trim()).filter(Boolean);
  // Keep the same string-only public projection. Object-shaped legacy chart
  // findings remain unmodified but are not automatically shared.
  return [...new Set(clean), ...recorded];
}
