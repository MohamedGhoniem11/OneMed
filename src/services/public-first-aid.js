import { publicFirstAidCards } from "../data/public-first-aid-cards.js";

const presetCards = Object.freeze({
  collapse: "cpr",
  seizure: "seizure",
  allergy: "allergicSwelling",
  choking: "choking",
  bleeding: "heavyBleeding",
  burn: "heatBurn",
  nosebleed: "nosebleed",
});

export const emergencyPresetIds = Object.freeze([...Object.keys(presetCards), "blood-type"]);

export function publicFirstAidPreset(preset, language, phoneNumber) {
  if (!Object.hasOwn(presetCards, preset)) return null;
  return renderFirstAidCard(presetCards[preset], language, phoneNumber);
}

function renderFirstAidCard(id, language, phoneNumber) {
  const ar = language === "ar";
  const phone = String(phoneNumber ?? "");
  if (!/^\d{2,6}$/.test(phone)) throw new TypeError("A valid local emergency telephone number is required.");
  const renderedPhone = ar ? phone.replace(/\d/g, d => String.fromCharCode(0x660 + Number(d))) : phone;
  const card = publicFirstAidCards[id];
  const steps = card[ar ? "ar" : "en"](renderedPhone);
  const references = card.refs.map(s => ({title: ar ? s.ar : s.en, source:s.publisher, section:s.section, url:s.url}));
  return {
    text: steps.join("\n\n"), references, sources: references.map(ref => ref.source + " - " + ref.section),
    mode: "offline", scope: card.scope,
    reviewStatus: "needs_physician_review", contentBasis: "public_first_aid_reference", followUp: false,
    disclaimer: ar ? "إرشادات إسعاف أولي عامة وليست تشخيصًا لحالة المصاب." : "General first-aid guidance, not an assessment of this person."
  };
}
