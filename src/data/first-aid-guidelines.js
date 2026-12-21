/**
 * Original bilingual first-aid review drafts. These are review materials, not
 * approved patient-facing content. Treat draft prose, incomplete metadata, and
 * legacy unreviewed snippets as ineligible for runtime medical answers.
 * The topic labels, lexical tags and official references can support routing.
 */
const TOPICS = [
  {
    "topic": "cpr",
    "source": "NHS: CPR",
    "section": "CPR on adults; CPR on children",
    "url": "https://www.nhs.uk/tests-and-treatments/first-aid/cpr/",
    "en": {
      "title": "CPR and abnormal breathing",
      "tags": [
        "cpr",
        "not breathing",
        "only gasping",
        "abnormal breathing",
        "cardiac arrest",
        "chest compressions",
        "aed"
      ],
      "text": "If the scene is safe and the person is unresponsive and not breathing normally, call emergency services immediately and put the call on speaker. Tell the operator if the person is only gasping. Follow the operator’s CPR instructions and ask someone else to bring an AED if available. Say whether the person is an adult, child or infant."
    },
    "ar": {
      "title": "الإنعاش القلبي الرئوي والتنفس غير الطبيعي",
      "tags": [
        "الإنعاش القلبي الرئوي",
        "انعاش قلبي",
        "لا يتنفس",
        "مش بيتنفس",
        "مش بيتنفس طبيعي",
        "بيشهق بس",
        "شهقات متقطعة",
        "توقف القلب",
        "ضغطات الصدر",
        "جهاز الصدمات"
      ],
      "text": "إذا كان المكان آمنًا والشخص لا يستجيب ولا يتنفس بصورة طبيعية، فاتصل بالإسعاف فورًا وافتح مكبر الصوت. أخبر متلقي البلاغ إن كان الشخص لا يصدر إلا شهقات متقطعة. اتبع تعليماته لبدء الإنعاش القلبي الرئوي، واطلب من شخص آخر إحضار جهاز الصدمات (AED) إن توفر. أخبره إن كان المصاب بالغًا أم طفلًا أم رضيعًا."
    }
  },
  {
    "topic": "choking",
    "source": "NHS: First aid",
    "section": "Choking",
    "url": "https://www.nhs.uk/tests-and-treatments/first-aid/",
    "en": {
      "title": "Choking",
      "tags": [
        "choking",
        "choked on food",
        "food stuck",
        "cannot cough",
        "can't cough",
        "cannot speak or breathe",
        "blocked airway"
      ],
      "text": "If the person cannot speak, cough effectively or breathe, call emergency services right away and follow age-appropriate instructions from the operator. If they can cough forcefully, encourage them to keep coughing and watch for any change. Do not reach into the mouth for an object you cannot see."
    },
    "ar": {
      "title": "الاختناق بسبب انسداد مجرى التنفس",
      "tags": [
        "اختناق",
        "شرقة",
        "شرق بالأكل",
        "شرق في الأكل",
        "لقمة واقفة",
        "الأكل واقف في الزور",
        "مش قادر يكح",
        "مش قادر يتكلم ويتنفس",
        "انسداد مجرى التنفس"
      ],
      "text": "إذا كان الشخص لا يستطيع الكلام أو السعال بقوة أو التنفس، فاتصل بالإسعاف فورًا واتبع تعليمات متلقي البلاغ المناسبة لعمره. إذا كان يسعل بقوة، شجّعه على الاستمرار وانتبه لأي تغير. لا تدخل أصابعك في فمه بحثًا عن جسم لا تراه."
    }
  },
  {
    "topic": "severe-bleeding",
    "source": "NHS inform: Severe bleeding first aid",
    "section": "Step 1 and Step 2",
    "url": "https://www.nhsinform.scot/tests-and-treatments/first-aid/severe-bleeding-first-aid/",
    "en": {
      "title": "Severe bleeding",
      "tags": [
        "severe bleeding",
        "bleeding heavily",
        "losing a lot of blood",
        "blood spurting",
        "heavy bleeding",
        "wound won't stop bleeding"
      ],
      "text": "Call emergency services for heavy bleeding. If it is safe to help, hold a clean dressing or cloth firmly against the wound. If something is stuck in it, leave it in place and press on either side, not on the object. Keep the pressure on and follow the operator’s instructions."
    },
    "ar": {
      "title": "نزيف شديد",
      "tags": [
        "نزيف شديد",
        "نزف غزير",
        "بينزف كتير",
        "دم كتير من الجرح",
        "الدم بيندفع",
        "النزيف مش بيقف",
        "جرح بينزف كتير"
      ],
      "text": "اتصل بالإسعاف عند وجود نزيف شديد. إذا كان التدخل آمنًا، فاضغط بثبات على الجرح بضمادة أو قطعة قماش نظيفة. إذا كان هناك جسم مغروز في الجرح، فلا تنزعه ولا تضغط عليه؛ اضغط على جانبيه. استمر في الضغط واتبع تعليمات متلقي البلاغ."
    }
  },
  {
    "topic": "burns",
    "source": "NHS: Burns and scalds",
    "section": "How to treat a burn or scald; when to get medical help",
    "url": "https://www.nhs.uk/conditions/burns-and-scalds/",
    "en": {
      "title": "Burns and scalds",
      "tags": [
        "burns",
        "scald",
        "steam burn",
        "hot water burn",
        "chemical burn",
        "electrical burn",
        "burned skin"
      ],
      "text": "Make sure the heat source is safe to approach. For a heat burn, begin cooling the area under cool running water, aiming for 20 minutes if safe. Do not use ice or pull off anything stuck to the skin. For a large or deep burn, an electrical or chemical burn, or breathing trouble, get emergency help and follow the operator."
    },
    "ar": {
      "title": "الحروق وحروق السوائل الساخنة",
      "tags": [
        "حرق",
        "حروق",
        "حرق من ماء ساخن",
        "حرق من ميه سخنة",
        "حرق بالبخار",
        "حرق كهربائي",
        "حرق كيماوي",
        "حرق كيميائي",
        "اتحرق"
      ],
      "text": "تأكد أولًا من أن الاقتراب من مكان الحرق آمن. في الحرق الناتج عن حرارة، ابدأ تبريد المنطقة بماء جارٍ بارد غير مثلّج، وحاول الاستمرار نحو ٢٠ دقيقة إذا كان ذلك آمنًا. لا تضع الثلج ولا تنزع ما التصق بالجلد. اتصل بالإسعاف إذا كان الحرق كبيرًا أو عميقًا أو كهربائيًا أو كيميائيًا، أو إذا ظهرت صعوبة في التنفس، واتبع تعليماتهم."
    }
  },
  {
    "topic": "seizure",
    "source": "NHS: What to do if someone has a seizure (fit)",
    "section": "Helping during a seizure; when to call an ambulance",
    "url": "https://www.nhs.uk/symptoms/what-to-do-if-someone-has-a-seizure-fit/",
    "en": {
      "title": "Seizure",
      "tags": [
        "seizure",
        "epileptic fit",
        "convulsions",
        "shaking and unresponsive",
        "jerking uncontrollably", "seizure lasting",
      ],
      "text": "Move dangerous objects away and cushion the head if possible. Do not hold the person down or put anything in their mouth. Note when the seizure starts and monitor breathing and recovery. Call emergency services if it is a first known seizure, lasts more than five minutes, repeats without recovery, causes an injury, or breathing is difficult. Do not wait if you are unsure how serious it is."
    },
    "ar": {
      "title": "نوبة تشنج",
      "tags": [
        "تشنج",
        "تشنجات",
        "نوبة صرع",
        "بيتشنج",
        "جسمه بيتهز ومش بيرد",
        "بيترعش ومش واعي",
        "خلجات متكررة"
      ],
      "text": "أبعد الأشياء التي قد تؤذيه وضع شيئًا لينًا تحت رأسه إن أمكن. لا تقيّد حركته ولا تضع شيئًا في فمه. لاحظ وقت بدء النوبة وراقب التنفس وعودة الاستجابة. اتصل بالإسعاف إذا كانت هذه أول نوبة معروفة، أو استمرت أكثر من خمس دقائق، أو تكررت دون أن يستعيد وعيه، أو حدثت إصابة أو صعوبة في التنفس. لا تنتظر إذا لم تكن متأكدًا من خطورة الحالة."
    }
  },
  {
    "topic": "stroke",
    "source": "NHS: Symptoms of a stroke",
    "section": "Check for signs of a stroke; immediate action",
    "url": "https://www.nhs.uk/conditions/stroke/symptoms/",
    "en": {
      "title": "Possible stroke",
      "tags": [
        "stroke",
        "face drooping",
        "arm weakness",
        "slurred speech",
        "one sided weakness",
        "sudden trouble speaking",
        "fast stroke"
      ],
      "text": "Call emergency services immediately for sudden facial drooping, weakness in one arm or trouble speaking, even if the signs go away. Note when the person was last known to be well if you can, without delaying the call. Follow the operator’s instructions."
    },
    "ar": {
      "title": "اشتباه في سكتة دماغية",
      "tags": [
        "سكتة دماغية",
        "جلطة دماغية",
        "جلطة في المخ",
        "ميل في الوجه",
        "وشه مال",
        "ضعف في ذراع",
        "ذراعه ضعفت",
        "كلامه متلخبط فجأة",
        "صعوبة كلام مفاجئة"
      ],
      "text": "اتصل بالإسعاف فورًا عند ظهور ميل مفاجئ في الوجه أو ضعف في إحدى الذراعين أو صعوبة في الكلام، حتى لو اختفت الأعراض. لاحظ آخر وقت كان فيه الشخص بحالته المعتادة إن أمكن، من دون تأخير الاتصال. اتبع تعليمات متلقي البلاغ."
    }
  },
  {
    "topic": "heart-attack",
    "source": "NHS: Heart attack",
    "section": "Symptoms; while waiting for medical help",
    "url": "https://www.nhs.uk/conditions/heart-attack/",
    "en": {
      "title": "Possible heart attack",
      "tags": [
        "heart attack",
        "chest pressure",
        "crushing chest pain",
        "tight chest pain",
        "chest pain spreading to arm",
        "chest pain spreading to jaw"
      ],
      "text": "Call emergency services immediately for suspected heart attack, such as pressure-like chest discomfort with trouble breathing. Keep the person at rest in a comfortable position and watch for changes in responsiveness or breathing. Do not have them drive. Follow the operator’s instructions rather than starting a medication from this guide."
    },
    "ar": {
      "title": "اشتباه في نوبة قلبية",
      "tags": [
        "نوبة قلبية",
        "جلطة قلبية",
        "أزمة قلبية",
        "ضغط في الصدر",
        "وجع صدر شديد",
        "ألم صدر ممتد للذراع",
        "ألم صدر ممتد للفك",
        "وجع صدر وضيق نفس"
      ],
      "text": "اتصل بالإسعاف فورًا عند الاشتباه في نوبة قلبية، مثل ألم ضاغط في الصدر مع صعوبة في التنفس. ساعد الشخص على الراحة في وضع مريح وراقب أي تغير في استجابته أو تنفسه. لا تدعه يقود السيارة. اتبع تعليمات متلقي البلاغ ولا تبدأ دواءً بناءً على هذا الدليل."
    }
  },
  {
    "topic": "fainting",
    "source": "NHS: Fainting",
    "section": "When and where to get medical help; if you see someone faint",
    "url": "https://www.nhs.uk/symptoms/fainting/",
    "en": {
      "title": "Fainting or passing out",
      "tags": [
        "fainted",
        "fainting",
        "passed out",
        "fainted and won't wake up",
        "fainted while exercising", "fainted and fell",
      ],
      "text": "Check for response and normal breathing. Call emergency services if the person is not breathing normally, does not wake quickly, has not fully recovered, or has chest pain, serious injury, or difficulty speaking or moving. Stay with them and follow the operator’s instructions."
    },
    "ar": {
      "title": "إغماء أو فقدان وعي",
      "tags": [
        "إغماء",
        "اغمى عليه",
        "أغمي عليها",
        "مغمي عليه",
        "مغمي عليها",
        "أغمى عليه ومش بيفوق",
        "فقد الوعي",
        "وقع ومش بيرد"
      ],
      "text": "تحقق من استجابة الشخص ومن أنه يتنفس بصورة طبيعية. اتصل بالإسعاف إذا كان تنفسه غير طبيعي، أو لم يستيقظ سريعًا، أو لم يستعد وعيه بالكامل، أو ظهر ألم في الصدر أو إصابة خطيرة أو صعوبة في الكلام أو الحركة. ابق معه واتبع تعليمات متلقي البلاغ."
    }
  },
  {
    "topic": "severe-allergic-reaction",
    "source": "NHS: Anaphylaxis",
    "section": "Immediate action; what to do if you have anaphylaxis",
    "url": "https://www.nhs.uk/conditions/anaphylaxis/",
    "en": {
      "title": "Severe allergic reaction",
      "tags": [
        "anaphylaxis",
        "severe allergic reaction",
        "throat swelling",
        "tongue swelling",
        "allergy and struggling to breathe",
        "epipen"
      ],
      "text": "Call emergency services immediately if the throat or tongue swells or breathing becomes difficult after a possible allergic reaction. Do not let the person stand or walk. Tell the operator if the person has their own prescribed adrenaline auto-injector, and follow the operator’s instructions."
    },
    "ar": {
      "title": "حساسية شديدة أو تأق",
      "tags": [
        "حساسية شديدة",
        "صدمة تحسسية",
        "تأق",
        "تورم اللسان",
        "تورم الحلق",
        "لسانه ورم",
        "زوره وارم ومش قادر يتنفس",
        "حساسية مع ضيق نفس",
        "إبينفرين"
      ],
      "text": "اتصل بالإسعاف فورًا إذا تورّم الحلق أو اللسان أو ظهرت صعوبة في التنفس بعد تفاعل تحسسي محتمل. لا تدع الشخص يقف أو يمشي. أخبر متلقي البلاغ إذا كان معه قلم الأدرينالين الموصوف له، واتبع تعليماته."
    }
  },
  {
    "topic": "fractures",
    "source": "American Heart Association and American Red Cross: 2024 Guidelines for First Aid",
    "section": "First Aid for Fractures",
    "url": "https://cpr.heart.org/en/resuscitation-science/2024-first-aid-guidelines",
    "en": {
      "title": "Possible fracture",
      "tags": [
        "broken bone",
        "fracture",
        "deformed arm",
        "deformed leg",
        "suspected broken bone",
        "bone sticking out"
      ],
      "text": "Keep the injured part supported in the position you found it. Do not try to straighten it or push a bone back into place. Avoid moving someone with a possible neck or back injury unless there is immediate danger. Call emergency services for major injury, a bone visible through the skin, or heavy bleeding."
    },
    "ar": {
      "title": "اشتباه في كسر",
      "tags": [
        "كسر",
        "عظمة مكسورة",
        "كسر في الذراع",
        "كسر في الرجل",
        "عظمة بارزة",
        "دراعه اتكسر",
        "رجله اتكسرت",
        "كسر مفتوح"
      ],
      "text": "اسند الجزء المصاب في الوضع الذي وجدته عليه. لا تحاول فرده أو إعادة العظم إلى مكانه بالقوة. تجنب تحريك الشخص عند احتمال إصابة الرقبة أو الظهر ما لم يكن هناك خطر مباشر. اتصل بالإسعاف عند حدوث إصابة كبيرة أو ظهور عظم من الجلد أو وجود نزيف شديد."
    }
  },
  {
    "topic": "poisoning",
    "source": "NHS: Poisoning",
    "section": "What to do while waiting for medical help",
    "url": "https://www.nhs.uk/conditions/poisoning/",
    "en": {
      "title": "Suspected poisoning",
      "tags": [
        "poisoning",
        "swallowed chemicals",
        "inhaled fumes",
        "overdose",
        "swallowed cleaning fluid",
        "possible poisoning"
      ],
      "text": "Keep yourself away from fumes, spills and other hazards. For suspected poisoning, get urgent professional help; if the person is drowsy, unresponsive or struggling to breathe, call emergency services immediately. Do not make them vomit or give food or drink. Tell the operator what was involved if you can identify it safely."
    },
    "ar": {
      "title": "اشتباه في تسمم",
      "tags": [
        "تسمم",
        "شرب منظف",
        "بلع مادة كيميائية",
        "استنشق غاز",
        "استنشق أبخرة",
        "جرعة زائدة",
        "أخذ حبوب كثيرة",
        "بلع سم"
      ],
      "text": "ابتعد عن الأبخرة والمواد المنسكبة وأي خطر آخر. عند الاشتباه في تسمم اطلب مشورة طبية عاجلة؛ واتصل بالإسعاف فورًا إذا كان الشخص شديد النعاس أو لا يستجيب أو يجد صعوبة في التنفس. لا تحاول إجباره على القيء ولا تعطه طعامًا أو شرابًا. أخبر متلقي البلاغ بالمادة إن استطعت تحديدها بأمان."
    }
  },
  {
    "topic": "diabetic-emergency",
    "source": "NHS: Low blood sugar (hypoglycaemia)",
    "section": "How to treat severe low blood sugar",
    "url": "https://www.nhs.uk/conditions/low-blood-sugar-hypoglycaemia/",
    "en": {
      "title": "Diabetic emergency or suspected low blood sugar",
      "tags": [
        "diabetic emergency",
        "low blood sugar",
        "hypoglycemia",
        "hypoglycaemia",
        "diabetic collapsed",
        "diabetes and confused",
        "severe hypo"
      ],
      "text": "Call emergency services if someone with suspected low blood sugar is not responding normally, has a seizure, or cannot swallow safely. Give nothing by mouth if they are drowsy or unresponsive. Stay with them, watch their breathing and follow the operator’s instructions."
    },
    "ar": {
      "title": "حالة طارئة مرتبطة بالسكري أو اشتباه في هبوط السكر",
      "tags": [
        "هبوط السكر",
        "انخفاض سكر الدم",
        "السكر واطي",
        "مريض سكري فقد الوعي",
        "مريض سكر مش واعي",
        "السكر نزل",
        "نقص سكر الدم"
      ],
      "text": "اتصل بالإسعاف إذا كان هناك اشتباه في هبوط السكر والشخص لا يستجيب بشكل طبيعي، أو حدثت له نوبة تشنج، أو لا يستطيع البلع بأمان. لا تعطه شيئًا بالفم إذا كان شديد النعاس أو لا يستجيب. ابق معه وراقب تنفسه واتبع تعليمات متلقي البلاغ."
    }
  },
  {
    "topic": "heat-stroke",
    "source": "NHS: Heat exhaustion and heatstroke",
    "section": "Immediate action; what to do while waiting for help with heatstroke",
    "url": "https://www.nhs.uk/conditions/heat-exhaustion-heatstroke/",
    "en": {
      "title": "Possible heatstroke",
      "tags": [
        "heatstroke",
        "heat stroke",
        "confused in the heat",
        "passed out in the heat",
        "collapsed in heat",
        "hot and confused"
      ],
      "text": "Call emergency services if heat exposure is followed by confusion, a seizure or collapse. Move the person to shade or a cooler place if it is safe. Begin cooling their skin with cool water and airflow while you wait. Do not give anything by mouth if they are not fully alert. Follow the operator’s instructions."
    },
    "ar": {
      "title": "اشتباه في ضربة حرارة",
      "tags": [
        "ضربة حرارة",
        "ضربة شمس",
        "تلخبط في الحر",
        "أغمي عليه في الحر",
        "وقع في الحر",
        "حر شديد مع تشوش",
        "إنهاك حراري مع فقد الوعي"
      ],
      "text": "اتصل بالإسعاف إذا حدث تشوش أو تشنج أو فقدان وعي بعد التعرض لحر شديد. انقل الشخص إلى الظل أو مكان أبرد إذا كان ذلك آمنًا. ابدأ تبريد جلده بماء بارد وتهوية أثناء انتظار المساعدة. لا تعطه شيئًا بالفم إذا لم يكن يقظًا تمامًا. اتبع تعليمات متلقي البلاغ."
    }
  },
  {
    "topic": "drowning",
    "source": "Resuscitation Council UK: 2025 First Aid Guidelines",
    "section": "Environmental emergencies: Drowning",
    "url": "https://www.resus.org.uk/professional-library/2025-resuscitation-guidelines/first-aid-guidelines",
    "en": {
      "title": "Drowning or trouble in water",
      "tags": [
        "drowning",
        "nearly drowned",
        "underwater",
        "not breathing after swimming",
        "submerged in water",
        "person struggling in water"
      ],
      "text": "Call emergency services and alert a lifeguard if one is nearby. Do not enter the water unless trained and it is safe; from land, use flotation aid if safe. Once the person is on land, tell the operator whether they respond and breathe normally. Follow the operator’s drowning-specific resuscitation instructions."
    },
    "ar": {
      "title": "غرق أو تعرّض لخطر في الماء",
      "tags": [
        "غرق",
        "بيغرق",
        "غرقان",
        "غرق في البحر",
        "غرق في المسبح",
        "كان تحت الميه",
        "مش بيتنفس بعد السباحة",
        "خطر في الماء"
      ],
      "text": "اتصل بالإسعاف ونبّه المنقذ إن كان قريبًا. لا تدخل الماء ما لم تكن مدربًا وكان ذلك آمنًا؛ ويمكن المساعدة من اليابسة بوسيلة طفو إذا كان ذلك آمنًا. بعد إخراج الشخص إلى اليابسة، أخبر متلقي البلاغ هل يستجيب ويتنفس بصورة طبيعية، واتبع تعليماته للإنعاش في حالات الغرق."
    }
  },
  {
    "topic": "nosebleed",
    "source": "NHS: Nosebleed",
    "section": "How to stop a nosebleed; when to seek emergency help",
    "url": "https://www.nhs.uk/conditions/nosebleed/",
    "en": {
      "title": "Nosebleed",
      "tags": [
        "nosebleed",
        "nose bleed",
        "bleeding from nose",
        "epistaxis",
        "blood from nose", "nose bleeding will not stop",
      ],
      "text": "For heavy bleeding, difficulty breathing, or bleeding after a serious injury, get urgent help. For a straightforward nosebleed, sit upright, lean forward and pinch the soft part of the nose continuously for 10 to 15 minutes. Do not tip the head back. Seek urgent help if the bleeding continues or the person feels weak or dizzy."
    },
    "ar": {
      "title": "نزيف الأنف",
      "tags": [
        "نزيف الأنف",
        "نزيف من الأنف",
        "رعاف",
        "مناخيري بتنزل دم",
        "دم من الأنف",
        "نزف الأنف",
        "الأنف بينزف"
      ],
      "text": "اطلب مساعدة عاجلة إذا كان النزيف غزيرًا، أو ظهرت صعوبة في التنفس، أو بدأ النزيف بعد إصابة خطيرة. في نزيف الأنف البسيط، اجلس مستقيمًا ومِل إلى الأمام واضغط على الجزء اللين من الأنف دون انقطاع مدة ١٠ إلى ١٥ دقيقة. لا تُرجع رأسك إلى الخلف. اطلب مساعدة عاجلة إذا استمر النزيف أو شعر الشخص بضعف أو دوار."
    }
  }
];

export const FIRST_AID_GUIDELINES = Object.freeze(
  TOPICS.flatMap(({ topic, source, section, url, en, ar }) =>
    [["en", en], ["ar", ar]].map(([language, { title, tags, text }]) => Object.freeze({
      id: `first-aid-${topic}-${language}`,
      scope: "public-first-aid",
      topic,
      language,
      title,
      tags: Object.freeze(tags),
      source,
      section,
      url,
      text,
      version: "1-draft",
      reviewStatus: "needs_physician_review",
    })),
  ),
);
