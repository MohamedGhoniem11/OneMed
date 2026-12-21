# Review-only bilingual first-aid corpus

**Release gate: pending independent review by an Arabic-speaking physician.** Nothing in the corpus is approved for live medical guidance. Do not publish the draft prose, expose it in an API response, or send it to a hosted model. Reviewing or testing a build does not constitute medical approval.

The files in this repository handle academic, synthetic evaluation. The application must direct a possible emergency to the configured local emergency service without delaying for retrieval, a link, sign-in, or language selection. Draft topic labels, lexical search hints and official references may help classify a topic and provide an optional source. A failed or weak match must never present an arbitrary neighboring topic as medical guidance.

The responder may separately provide short, general first-aid directions based on official public references for specific supported prompts. Those responses do not use any draft corpus text. Keep clinical review pending for the application and the Arabic translations; local testing and source citation are not clinical sign-off.

## Corpus format

`src/data/first-aid-guidelines.js` exports `FIRST_AID_GUIDELINES`. Each of the 15 topics has an English and Arabic record. All 30 records have `reviewStatus: "needs_physician_review"`; no record is approved. `topic`, language, source URL and section are explicit; each version identifies a draft, not approval or a guideline publication date. Text is original dispatcher-first review material, not reproduced source text or a localized clinical protocol.

| English topic | Arabic draft label | Reference and section |
| --- | --- | --- |
| CPR and abnormal breathing | الإنعاش القلبي الرئوي والتنفس غير الطبيعي | [NHS: CPR](https://www.nhs.uk/tests-and-treatments/first-aid/cpr/), CPR on adults; CPR on children |
| Choking | الاختناق بسبب انسداد مجرى التنفس | [NHS: First aid](https://www.nhs.uk/tests-and-treatments/first-aid/), Choking |
| Severe bleeding | نزيف شديد | [NHS inform: Severe bleeding first aid](https://www.nhsinform.scot/tests-and-treatments/first-aid/severe-bleeding-first-aid/), Step 1 and Step 2 |
| Burns and scalds | الحروق وحروق السوائل الساخنة | [NHS: Burns and scalds](https://www.nhs.uk/conditions/burns-and-scalds/), How to treat a burn or scald; when to get medical help |
| Seizure | نوبة تشنج | [NHS: What to do if someone has a seizure (fit)](https://www.nhs.uk/symptoms/what-to-do-if-someone-has-a-seizure-fit/), Helping during a seizure; when to call an ambulance |
| Possible stroke | اشتباه في سكتة دماغية | [NHS: Symptoms of a stroke](https://www.nhs.uk/conditions/stroke/symptoms/), Check for signs of a stroke; immediate action |
| Possible heart attack | اشتباه في نوبة قلبية | [NHS: Heart attack](https://www.nhs.uk/conditions/heart-attack/), Symptoms; while waiting for medical help |
| Fainting or passing out | إغماء أو فقدان وعي | [NHS: Fainting](https://www.nhs.uk/symptoms/fainting/), When and where to get medical help; if you see someone faint |
| Severe allergic reaction | حساسية شديدة أو تأق | [NHS: Anaphylaxis](https://www.nhs.uk/conditions/anaphylaxis/), Immediate action; what to do if you have anaphylaxis |
| Possible fracture | اشتباه في كسر | [American Heart Association and American Red Cross: 2024 Guidelines for First Aid](https://cpr.heart.org/en/resuscitation-science/2024-first-aid-guidelines), First Aid for Fractures |
| Suspected poisoning | اشتباه في تسمم | [NHS: Poisoning](https://www.nhs.uk/conditions/poisoning/), What to do while waiting for medical help |
| Diabetic emergency or suspected low blood sugar | حالة طارئة مرتبطة بالسكري أو اشتباه في هبوط السكر | [NHS: Low blood sugar (hypoglycaemia)](https://www.nhs.uk/conditions/low-blood-sugar-hypoglycaemia/), How to treat severe low blood sugar |
| Possible heatstroke | اشتباه في ضربة حرارة | [NHS: Heat exhaustion and heatstroke](https://www.nhs.uk/conditions/heat-exhaustion-heatstroke/), Immediate action; what to do while waiting for help with heatstroke |
| Drowning or trouble in water | غرق أو تعرّض لخطر في الماء | [Resuscitation Council UK: 2025 First Aid Guidelines](https://www.resus.org.uk/professional-library/2025-resuscitation-guidelines/first-aid-guidelines), Environmental emergencies: Drowning |
| Nosebleed | نزيف الأنف | [NHS: Nosebleed](https://www.nhs.uk/conditions/nosebleed/), How to stop a nosebleed; when to seek emergency help |

## Review checklist

1. Have an independent physician fluent in Arabic review both languages for each topic using the cited primary source and current local first-aid policy. Check adult, child and infant distinctions, consequential exceptions, and time-critical escalation. If a topic needs an age-specific, clinician-prescribed or operator-directed intervention, preserve that boundary instead of generalizing it.
2. Confirm English, Arabic and bilingual fixtures choose the same intended topic when appropriate, use familiar local terms, and do not confuse normal breathing with gasping, a brief faint with persistent loss of responsiveness, or any different urgent condition. Evaluate an unclear situation, absent retrieval and UI error separately. Do not test with real patient messages.
3. Verify that emergency number, ownership and authorization come from server context; that generic emergency guidance appears without waiting for any cloud call; and that draft steps are unavailable in live and production responses even on a high-confidence match.
4. Record reviewer, date, exact corpus version, approved wording, approved jurisdiction and source changes in a controlled review record. Do not change a row's status by assumption or as a workaround for retrieval. A local pass verifies the guard and language plumbing only.
5. Separately review sample clinician outputs, bilingual emergency texts, configurable emergency contact behavior and de-identified real OCR forms in an approved environment before considering release.

## Current evidence

Local structural checks passed: 15 paired topics, 30 unique IDs, Arabic-script text and tags on all Arabic rows, direct HTTPS links on four official publisher domains, no placeholder text and no hardcoded emergency number in draft prose. A memory-only sweep passed for all 30 primary English/Arabic topic phrases: each returned matching topic/source metadata and no draft medical text with external embedding disabled. This checks canonical phrases, not general-language retrieval accuracy, correctness of first-aid decisions or clinical approval. This corpus uses no patient record, and no live provider was called to prepare it.
