import { getStore } from "../store/index.js";
import { auditRequest } from "./audit.service.js";
import { httpError } from "../utils/http-error.js";

// Patient-only preparedness, never triage or treatment. Match a tiny exact
// allowlist of profile entries, not notes, medications, symptoms, or lab values.
// Keep this module out of the QR/NFC token routes: even a changed ordering or
// conditional sentence could disclose an otherwise hidden condition.
const guides = [
  {
    aliases: ["epilepsy", "صرع", "الصرع"],
    url: "https://www.nhs.uk/symptoms/what-to-do-if-someone-has-a-seizure-fit/",
    en: ["Seizure preparedness", "If your care team gave you a seizure action plan, review it with someone you trust. Ask the team when they should call for emergency help and what they should do while waiting."],
    ar: ["الاستعداد لنوبات التشنج", "لو فريقك الطبي كتب لك خطة للتعامل مع نوبات التشنج، راجعها مع حد بتثق فيه. اسأل الفريق إمتى لازم يتصلوا بالإسعاف وإيه اللي يعملوه لحد ما المساعدة توصل."],
  },
  {
    aliases: ["type 1 diabetes", "type 2 diabetes", "سكري النوع الأول", "سكري النوع الثاني", "السكري من النوع الأول", "السكري من النوع الثاني"],
    url: "https://www.nhs.uk/conditions/low-blood-sugar-hypoglycaemia/",
    en: ["Low blood sugar preparedness", "Ask your care team whether you are at risk of low blood sugar and whether you need a written action plan. If you have a plan, show someone you trust where to find it and go through it together."],
    ar: ["الاستعداد لهبوط السكر", "اسأل فريقك الطبي إذا كنت معرّض لهبوط السكر وإذا كنت محتاج خطة مكتوبة. لو عندك خطة، ورّي حد بتثق فيه مكانها وراجعوها مع بعض."],
  },
  {
    aliases: ["asthma", "ربو", "الربو"],
    url: "https://www.nhs.uk/conditions/asthma/",
    en: ["Asthma attack preparedness", "Keep your clinician’s asthma action plan somewhere you can find it quickly. If you do not have a plan, ask your care team what to do if your breathing gets worse."],
    ar: ["الاستعداد لأزمة الربو", "خلّي خطة التعامل مع الربو اللي كتبها لك الطبيب في مكان تقدر توصل له بسرعة. لو ما عندكش خطة، اسأل فريقك الطبي تعمل إيه لو التنفس بقى أصعب."],
  },
];

function topicsFor(reported, language) {
  const entries = new Set((Array.isArray(reported) ? reported.slice(0, 30) : [])
    .filter((entry) => typeof entry === "string" && entry.length <= 60)
    .map((entry) => entry.trim().normalize("NFC").toLowerCase()));
  return guides.flatMap((guide) => {
    if (!guide.aliases.some((alias) => entries.has(alias))) return [];
    const [title, text] = guide[language];
    return [{ title, text, reference: { url: guide.url, label: language === "ar" ? "المصدر: هيئة الصحة البريطانية (بالإنجليزية)" : "Source: NHS" } }];
  });
}

export async function patientFirstAid(req, res, next) {
  try {
    const body = req.body;
    if (Object.keys(req.query || {}).length || !body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).length !== 2 || body.usePrivateProfile !== true
      || !["en", "ar"].includes(body.language)) {
      throw httpError(400, "Choose a supported language and explicitly request private profile use");
    }
    const self = await getStore().get("patients", req.user.uid);
    if (!self) throw httpError(404, "Patient not found");
    const topics = topicsFor(self.chronicDiseases, body.language);
    await auditRequest(req, { action: "private_first_aid_viewed", resourceType: "patient", patientId: req.user.uid });
    res.json({ topics, reviewStatus: "needs_physician_review" });
  } catch (error) { next(error); }
}
