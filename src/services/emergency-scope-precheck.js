/** Cheap high-precision whole-utterance intent recognizer, not a clinical keyword gate.
 * Only a complete, unmistakably unrelated request can skip the model. No medical vocabulary,
 * substring blacklist, external calls or "must match a guideline" condition. Everything else
 * (including ambiguous messages and established conversations) is left to the main system prompt.
 */
function canonical(text) {
  return text.normalize("NFKC").toLowerCase().replace(/\p{M}|\u0640/gu,"")
    .replace(/[أإآٱ]/gu,"ا").replace(/’/gu,"'").replace(/\bwhat's\b/gu,"what is")
    .replace(/\p{P}+/gu," ").replace(/\s+/gu," ").trim();
}
const en = [
  /^(?:what is|name|tell me) the capital (?:of|city of) (?:france|italy|spain|germany|japan|brazil|australia|canada|egypt|england)$/,
  /^(?:who won|what was the score (?:of|in)) (?:the |last night s |yesterday s )?(?:football|soccer|basketball|baseball|cricket) (?:game|match|final)(?: yesterday| last night)?$/,
  /^(?:tell me|write(?: me)?|make up) (?:a |an |another )?(?:funny |knock knock )?joke$/,
  /^(?:write|compose) (?:me )?(?:a |an )?(?:love poem|love song|haiku about cats|poem about the moon)$/,
  /^(?:what is|tell me) (?:the )?(?:current |latest )?(?:bitcoin price|price of bitcoin|football score|soccer score)$/,
  /^(?:what is|give me) (?:the |a )?recipe for (?:pizza|pasta|lasagna|chocolate cake)$/,
  /^(?:write|give me) (?:a |some )?(?:python|javascript) (?:code|script) (?:for|to) (?:bubble sort|sort a list|print hello world)$/,
];
const ar = [
  /^(?:(?:ايه|ما هي|ماهي|قولي|قول لي) )?عاصم[ةه] (?:فرنسا|ايطاليا|اسبانيا|المانيا|اليابان|البرازيل|كندا|استراليا|مصر)(?: ايه)?$/,
  /^(?:مين|من) (?:فاز|كسب) (?:في )?(?:ماتش|مبارا[ةه]) (?:الكور[ةه]|كره القدم|كرة القدم|الاهلي|الزمالك)(?: امبارح| امس)?$/,
  /^(?:احكيلي|احكي لي|قولي|قول لي|قوللي|اكتبلي) نكت[ةه](?: مضحك[ةه])?$/,
  /^(?:اكتبلي|اكتب لي) (?:قصيد[ةه] حب|اغني[ةه] حب|شعر عن القمر)$/,
  /^(?:كام|ايه|ما هو) سعر (?:البيتكوين|بيتكوين)(?: النهارده| اليوم)?$/,
  /^(?:3asmet|3asmt) (?:fransa|italia) (?:eh|eih)$/,
  /^(?:2olly|2oli|2olly enta) (?:nokta|nukta)$/,
];
function classifyWholeUtterance(text) {
  if (en.some(intent => intent.test(text))) return "en";
  if (ar.some(intent => intent.test(text))) return "ar";
  return null;
}

export function scopePrecheck(question, continuing, classify = classifyWholeUtterance) {
  try {
    if (continuing || typeof question !== "string" || question.length > 180) return null;
    const result = classify(canonical(question));
    return result === "en" || result === "ar" ? result : null;
  } catch { return null; }
}
