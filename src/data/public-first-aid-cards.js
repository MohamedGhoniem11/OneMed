// Public, independently authored summaries of published first-aid instructions.
// Never substitute drafts, database rows, generated prose, or patient data here.
// These cards have NOT been clinically signed off for OneMed.
const source = (en, ar, publisher, section, url) => ({ en, ar, publisher, section, url });
const cpr = source("Adult CPR", "الإنعاش القلبي الرئوي للبالغ", "St John Ambulance", "Adult CPR", "https://www.sja.org.uk/first-aid-advice/cpr/");
const childCpr = source("Child and baby CPR", "إنعاش الطفل والرضيع", "American Red Cross", "Child and baby CPR", "https://www.redcross.org/take-a-class/cpr/performing-cpr/child-baby-cpr");
const seizure = source("Seizure first aid", "إسعاف المصاب بنوبة تشنج", "NHS", "Helping during a seizure; when to call an ambulance", "https://www.nhs.uk/symptoms/what-to-do-if-someone-has-a-seizure-fit/");
const seizureSafety = source("Keeping someone safe during a seizure", "حماية المصاب أثناء التشنج", "CDC", "First aid for seizures", "https://www.cdc.gov/epilepsy/first-aid-for-seizures/index.html");
const allergy = source("Severe allergic reactions", "الحساسية الشديدة", "NHS", "Anaphylaxis: what to do", "https://www.nhs.uk/conditions/anaphylaxis/");
const resus = source("First-aid guidelines", "إرشادات الإسعافات الأولية", "Resuscitation Council UK", "First Aid Guidelines 2025", "https://www.resus.org.uk/professional-library/2025-resuscitation-guidelines/first-aid-guidelines");
const nose = source("Nosebleed", "نزيف الأنف", "NHS", "Stopping a nosebleed; when to seek help", "https://www.nhs.uk/conditions/nosebleed/");
const burns = source("Burns and scalds", "الحروق والسلق", "NHS", "First aid and when to get medical help", "https://www.nhs.uk/conditions/burns-and-scalds/");
const bleed = source("Severe bleeding", "النزيف الشديد", "St John Ambulance", "First aid for severe bleeding", "https://www.sja.org.uk/first-aid-advice/severe-bleeding/");

export const publicFirstAidCards = {
  cpr: {
    scope: "emergency", refs: [cpr, childCpr],
    en: (n) => [
      "Call emergency services (" + n + ") now, on speaker. Ask someone to bring an AED (defibrillator).",
      "If the person does not respond and is not breathing normally, start CPR now. Occasional gasps are not normal breathing.",
      "For an adult: put both hands in the centre of the chest. Push hard and fast, 100–120 times a minute, letting the chest rise fully between pushes. If you cannot give rescue breaths, keep pressing. Switch on the AED when it arrives and follow its prompts.",
      "For a child or baby, give the dispatcher their age and follow the child-specific CPR instructions, including rescue breaths."
    ],
    ar: (n) => [
      "اتصل بالإسعاف (" + n + ") فورًا وشغّل مكبر الصوت. اطلب من شخص إحضار جهاز مزيل الرجفان الآلي (AED).",
      "إذا كان المصاب لا يستجيب ولا يتنفس بشكل طبيعي، ابدأ الإنعاش القلبي الرئوي فورًا. الشهقات المتقطعة ليست تنفسًا طبيعيًا.",
      "للبالغ: ضع يديك على منتصف الصدر واضغط بقوة وبسرعة، بمعدل ١٠٠ إلى ١٢٠ ضغطة في الدقيقة. دع الصدر يرتفع تمامًا بين الضغطات. إذا تعذّر عليك إعطاء أنفاس إنقاذ، فواصل الضغطات. شغّل جهاز مزيل الرجفان عند وصوله واتبع تعليماته.",
      "للطفل أو الرضيع: أخبر موظف الإسعاف بعمره واتبع إرشادات الإنعاش المناسبة لسنه، بما فيها أنفاس الإنقاذ."
    ]
  },
  childCpr: {
    scope: "emergency", refs: [childCpr],
    en: (n) => [
      "Call emergency services (" + n + ") now on speaker. Tell the dispatcher the child's age; ask someone to bring an AED.",
      "If the child or baby does not respond and has stopped breathing normally (including only gasping), start CPR immediately. Use the child or infant CPR you were trained in, including rescue breaths. If unsure, let the dispatcher guide hand placement, compressions and breaths for their age. Follow the AED prompts when it arrives."
    ],
    ar: (n) => [
      "اتصل بالإسعاف (" + n + ") الآن وشغّل مكبر الصوت. أخبر موظف الإسعاف بعمر الطفل واطلب إحضار جهاز مزيل الرجفان الآلي (AED).",
      "إذا كان الطفل أو الرضيع لا يستجيب ولا يتنفس طبيعيًا أو لا يصدر إلا شهقات، ابدأ الإنعاش فورًا. استخدم الطريقة التي تدربت عليها للأطفال أو الرضّع، بما فيها أنفاس الإنقاذ. إذا لم تكن متأكدًا، اتبع إرشادات الإسعاف لوضع اليد والضغطات والأنفاس بحسب عمره. اتبع تعليمات الجهاز عند وصوله."
    ]
  },
  collapse: {
    scope: "emergency", refs: [resus, cpr, childCpr],
    en: (n) => [
      "Call emergency services (" + n + ") now if they have collapsed and do not respond. Use speakerphone. Check whether they breathe normally; occasional gasps do not count.",
      "If breathing is absent or abnormal, start CPR and send for an AED. Follow the dispatcher's instructions for their age. If they are unresponsive but breathing normally and there is no suspected traumatic injury, roll them onto their side and continue checking their breathing."
    ],
    ar: (n) => [
      "إذا سقط المصاب ولم يستجب، اتصل بالإسعاف (" + n + ") فورًا وشغّل مكبر الصوت. تحقق من أن تنفّسه طبيعي؛ فالشهقات المتقطعة لا تكفي.",
      "إذا توقف التنفس أو كان غير طبيعي، ابدأ الإنعاش واطلب جهاز مزيل الرجفان الآلي (AED). اتبع تعليمات الإسعاف المناسبة لعمر المصاب. إذا كان لا يستجيب لكنه يتنفس طبيعيًا ولا يُشتبه في إصابة نتيجة حادث، ضعه على جانبه وواصل مراقبة تنفسه."
    ]
  },
  drowning: {
    scope: "emergency", refs: [resus],
    en: (n) => [
      "Call emergency services (" + n + ") now and alert a lifeguard. Do not enter the water unless trained and it is safe; reach or throw a flotation aid from safety.",
      "Once they are out of the water, check response and breathing. If unresponsive and not breathing normally, start CPR at once; rescue breaths are particularly important after drowning. Use the technique you know and follow the dispatcher's instructions; ask someone to bring an AED."
    ],
    ar: (n) => [
      "اتصل بالإسعاف (" + n + ") الآن ونبّه المنقذ. لا تدخل الماء إلا إذا كنت مدرّبًا وكان ذلك آمنًا. من مكان آمن مدّ وسيلة طفو أو ارمها للمصاب.",
      "بعد خروجه من الماء، تحقق من استجابته وتنفسه. إذا كان لا يستجيب ولا يتنفس طبيعيًا فابدأ الإنعاش فورًا؛ لأن أنفاس الإنقاذ مهمة خصوصًا بعد الغرق. اتبع الطريقة التي تعلمتها وإرشادات موظف الإسعاف واطلب إحضار جهاز مزيل الرجفان."
    ]
  },
  seizure: {
    scope: "first_aid", refs: [seizure, seizureSafety],
    en: (n) => [
      "Move hard or sharp objects away, cushion the head and note the start time. Do not restrain them or put anything in their mouth.",
      "Call emergency services (" + n + ") now if this is their first seizure, it reaches 5 minutes, another starts before recovery, they are injured, or they have trouble breathing. Do not wait for 5 minutes if any other danger sign is present.",
      "When the jerking stops, check breathing. If breathing normally, turn them gently onto their side and stay with them. If unresponsive and not breathing normally, start CPR and follow the dispatcher's instructions."
    ],
    ar: (n) => [
      "أبعد الأشياء الحادة أو الصلبة، وضع شيئًا لينًا تحت الرأس، وسجّل وقت بدء التشنج. لا تقيّد حركة المصاب ولا تضع أي شيء في فمه.",
      "اتصل بالإسعاف (" + n + ") فورًا إذا كانت هذه النوبة الأولى، أو استمر التشنج خمس دقائق، أو تكررت النوبة قبل الإفاقة، أو أُصيب المصاب، أو صعب عليه التنفس. لا تنتظر خمس دقائق إذا وجدت علامة خطر أخرى.",
      "بعد توقف التشنجات، تحقق من التنفس. إذا كان طبيعيًا، ضع المصاب برفق على جانبه وابقَ معه. إذا كان لا يستجيب ولا يتنفس طبيعيًا، ابدأ الإنعاش القلبي الرئوي واتبع تعليمات الإسعاف."
    ]
  },
  allergicSwelling: {
    scope: "emergency", refs: [allergy, resus],
    en: (n) => [
      "If the lips, tongue or throat swell suddenly, breathing or swallowing becomes difficult, or they feel faint after an allergic reaction, call emergency services (" + n + ") immediately. Tell the dispatcher it may be a severe allergic reaction.",
      "With these warning signs, help them use their own prescribed adrenaline auto-injector right away, following the instructions on the device. Have another person call if possible. Keep them lying down; if breathing is difficult, let them sit up slowly with legs outstretched. Do not let them stand or walk."
    ],
    ar: (n) => [
      "إذا تورّمت الشفتان أو اللسان أو الحلق فجأة، أو صعب التنفس أو البلع، أو شعر المصاب بأنه سيفقد الوعي بعد تفاعل تحسسي، فاتصل بالإسعاف (" + n + ") فورًا وأخبرهم باحتمال وجود حساسية شديدة.",
      "عند وجود هذه العلامات، ساعد المصاب على استخدام حاقن الأدرينالين الذاتي الموصوف له فورًا بحسب تعليمات الجهاز. اطلب من شخص آخر الاتصال إن أمكن. أبقه مستلقيًا؛ وإذا صعب عليه التنفس فساعده على الجلوس ببطء مع مدّ ساقيه. لا تدعه يقف أو يمشي."
    ]
  },
  nosebleed: {
    scope: "first_aid", refs: [nose],
    en: (n) => [
      "Sit upright, leaning forward. Using your thumb and finger, squeeze the soft part of the nose just above the nostrils for 10–15 uninterrupted minutes. Breathe through the mouth; do not tilt the head back.",
      "Get urgent medical help if the bleeding is heavy, follows a head injury, or continues after that pressure. If breathing is difficult or they feel faint, call emergency services (" + n + ")."
    ],
    ar: (n) => [
      "اجلس ومِل إلى الأمام. اضغط بالإبهام والسبابة على الجزء اللين من الأنف فوق فتحتيه مباشرة لمدة ١٠ إلى ١٥ دقيقة دون توقف. تنفّس من الفم ولا تُرجع الرأس إلى الخلف.",
      "اطلب رعاية طبية عاجلة إذا كان النزيف غزيرًا أو بعد إصابة في الرأس أو استمر بعد الضغط. إذا صعب التنفس أو شعر المصاب بقرب الإغماء، اتصل بالإسعاف (" + n + ")."
    ]
  },
  heavyBleeding: {
    scope: "emergency", refs: [bleed],
    en: (n) => [
      "Call emergency services (" + n + ") now for heavy bleeding. If safe, press firmly on the wound with a clean cloth or dressing. Ask another person to call while you keep pressure on it.",
      "If an object is embedded in the wound, leave it in place; press on either side rather than on the object. Keep checking their breathing while help comes."
    ],
    ar: (n) => [
      "اتصل بالإسعاف (" + n + ") فورًا عند حدوث نزيف غزير. إذا كان ذلك آمنًا، اضغط بقوة على الجرح بقطعة قماش نظيفة أو بضماد. اطلب من شخص آخر الاتصال بينما تواصل الضغط.",
      "إذا كان هناك جسم مغروس في الجرح فلا تنزعه. اضغط على جانبيه لا فوق الجسم نفسه. راقب تنفّس المصاب حتى وصول المساعدة."
    ]
  },
  heatBurn: {
    scope: "first_aid", refs: [burns],
    en: (n) => [
      "For a heat burn or scald, move away from the heat if safe. Cool the affected skin with cool running water for 20 minutes. Remove nearby jewellery or clothing, but leave anything stuck to the burn in place. Do not apply ice, oils or creams.",
      "Get urgent medical help for a large or deep burn, or a burn to the face or genitals. Call emergency services (" + n + ") for breathing difficulty or a life-threatening burn."
    ],
    ar: (n) => [
      "للحرق بسبب الحرارة أو سائل ساخن، ابتعد عن مصدر الحرارة إن كان ذلك آمنًا. برّد الجلد المصاب بماء جارٍ بارد باعتدال لمدة ٢٠ دقيقة. انزع الحليّ والملابس القريبة دون نزع ما التصق بالجلد. لا تضع ثلجًا أو زيتًا أو كريمًا.",
      "اطلب رعاية عاجلة للحروق الكبيرة أو العميقة أو حروق الوجه أو الأعضاء التناسلية. اتصل بالإسعاف (" + n + ") إذا صعب التنفس أو كان الحرق يهدد الحياة."
    ]
  },
  choking: {
    scope: "emergency", refs: [resus],
    en: (n) => [
      "If they cannot speak, breathe or cough effectively, get emergency help now (" + n + "). Tell the dispatcher the person's age and follow the age-specific choking instructions. If they can cough strongly, encourage coughing and stay beside them.",
      "Do not put fingers into their mouth to search for an object you cannot see. If they become unresponsive and are not breathing normally, begin CPR as the dispatcher directs."
    ],
    ar: (n) => [
      "إذا لم يستطع المصاب الكلام أو التنفس أو السعال بقوة فاطلب الإسعاف الآن (" + n + "). أخبر موظف الإسعاف بعمر المصاب واتبع إرشاداته للاختناق المناسبة للعمر. إن كان يستطيع السعال بقوة، فشجّعه على السعال وابقَ إلى جانبه.",
      "لا تُدخل أصابعك في الفم بحثًا عن شيء لا تراه. إذا فقد الاستجابة ولم يعد يتنفّس طبيعيًا، فابدأ الإنعاش وفق تعليمات الإسعاف."
    ]
  }
};
