// Policy for an established password replacement (account reset or change).
export const MIN_REPLACEMENT_PASSWORD = 12;
export const MAX_REPLACEMENT_PASSWORD = 100;
const bytes = new TextEncoder();

export function validReplacementPassword(value) {
  return typeof value === "string" && value.length >= MIN_REPLACEMENT_PASSWORD &&
    value.length <= MAX_REPLACEMENT_PASSWORD && value.trim() !== "" &&
    bytes.encode(value).length <= 256 && !Array.from(value).some(char => {
      const code = char.codePointAt(0);
      return code < 32 || code === 127;
    });
}
