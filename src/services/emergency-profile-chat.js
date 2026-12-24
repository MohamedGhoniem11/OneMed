// Static blood-type quick answer; receives the current opt-in projection only.
const nouns = { bloodGroup: ["blood type", "فصيلة الدم"], };
export function emergencyBloodTypePreset(visible, language) {
  const ar = language === "ar", label = nouns.bloodGroup[ar ? 1 : 0], value = visible.bloodGroup;
  const unavailable = ar
    ? `لا تتوفر معلومات عن «${label}» في بطاقة الطوارئ المفتوحة. لا يعني ذلك عدم وجودها.`
    : `No information about ${label} is shared on this Emergency ID. That does not mean it is absent.`;
  let text = unavailable;
  if (value) {
    text = ar ? `فصيلة الدم المعروضة في بطاقة الطوارئ هذه: ${value}. هذا سجل مشترك، وليس تأكيداً مخبرياً لنقل الدم.`
      : `Blood type shared on this Emergency ID: ${value}. This entry is not a lab confirmation for transfusion.`;
  }
  return { text, mode: "offline", scope: "emergency_profile", answerKind: "profile", followUp: false, disclaimer: "" };
}
