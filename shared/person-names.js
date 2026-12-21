// Public, side-effect-free validation shared by the browser and the API.
// Preserve the owner's spelling. Never translate, transliterate or split a legacy name.
export const MAX_FULL_NAME = 100;
export const normalizeFullName = (value) => value.trim().normalize("NFC").replace(/ {2,}/g, " ");
function spelling(script) {
  const letter = `(?=\\p{L})\\p{Script=${script}}`;
  const mark = `(?=\\p{M})\\p{Script_Extensions=${script}}`;
  const word = `(?:${letter}(?:${mark})*)+`;
  // Permit initials and joined names, but not digits, mixed scripts or direction controls.
  return new RegExp(`^${word}(?:(?: |[.'’‐‑-] ?)${word})*\\.?$`, "u");
}
export const fullNamePatterns = Object.freeze({ en: spelling("Latin"), ar: spelling("Arabic") });
export function validFullName(value, language) {
  if (typeof value !== "string") return false;
  const text = normalizeFullName(value);
  return text.length >= 2 && text.length <= MAX_FULL_NAME && fullNamePatterns[language].test(text);
}
export function nameForLocale(person, language) {
  if (!person) return "";
  const arabic = language?.toLowerCase().split("-")[0] === "ar";
  return (arabic ? person.nameAr : person.nameEn) || person.name || person.nameEn || person.nameAr || "";
}
