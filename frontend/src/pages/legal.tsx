import { Link } from 'react-router-dom';
import { PublicFrame } from './public-ui/PublicFrame';
import { usePublicCopy } from './public-ui/copy';

const LEGAL = {
  en: {
    privacy: {
      title: 'Privacy Policy',
      subtitle: 'What OneMed stores and how you can control access.',
      sections: [
        ['Use only synthetic information', 'OneMed stores profile details, identifiers, records, prescriptions, sharing choices, contacts and access events. Do not enter real personal, patient or contact information.'],
        ['How the information is used', 'The information provides a patient timeline, access to records based on consent, prescription fulfillment and an optional emergency view. Charts and reports reflect only their documented sources.'],
        ['What you choose to share', 'Treatment access requires your approval and has a defined scope. If you enable an emergency QR or NFC link, anyone with that link can view the fields you selected. Preview those fields before sharing, and revoke the link to stop future access. Local copies already saved by someone else cannot be recalled.'],
        ['Requesting deletion', 'Recording a deletion request does not delete records. This version does not offer a deletion service for real patient records or guarantee a completion date or retention period.'],
        ['Security and deployment limits', 'Protected pages use account, role and access checks. Access events can support review. These are implemented controls, not proof of production privacy, verified hosting location or legal compliance.'],
        ['Contact', 'For questions about access or privacy, contact the person who provided your account through your institution.'],
      ],
    },
    terms: {
      title: 'Terms of Use',
      subtitle: 'What you can use OneMed for and where its limits lie.',
      sections: [
        ['Not medical advice', 'OneMed helps authorized users find and share information. AI output is decision support only. It does not diagnose, prescribe, or replace a qualified clinician. Clinical decisions remain with the treating professional.'],
        ['Emergencies', 'Contact your local emergency service when immediate help is needed. The Emergency ID displays only selected information and is not a dispatch service. First-aid information does not replace professional help.'],
        ['Synthetic use only', 'Use fictional data and approved synthetic accounts. Do not enter real patient data or use OneMed for clinical decisions, actual orders, or emergency treatment.'],
        ['Account responsibility', 'Keep credentials and private links confidential. Do not use another person’s account or share someone else’s information. Ask your institution about suspected misuse.'],
        ['Availability', 'This version has not been validated for clinical care. Availability, response times, regulatory approval and production readiness are not guaranteed.'],
      ],
    },
    back: 'Back to home', related: 'Related information',
  },
  ar: {
    privacy: {
      title: 'سياسة الخصوصية',
      subtitle: 'ما الذي يحفظه OneMed وكيف تتحكّم في الوصول إليه.',
      sections: [
        ['استخدم معلومات اصطناعية فقط', 'يحفظ OneMed تفاصيل الملف الشخصي والمعرّفات والسجلات والوصفات وخيارات المشاركة وجهات الاتصال وأحداث الوصول. لا تُدخل معلومات شخصية أو بيانات مرضى أو جهات اتصال حقيقية.'],
        ['كيف تُستخدم هذه المعلومات؟', 'تُستخدم هذه المعلومات لعرض سجلات المريض بترتيب زمني، وإتاحة الوصول إليها بموافقته، ومتابعة صرف الوصفات، وعرض بيانات الطوارئ التي يختار مشاركتها. تعكس الرسوم والتقارير مصادر المعلومات الموثّقة فقط.'],
        ['ما تختار مشاركته', 'يتطلّب الوصول بغرض العلاج موافقتك ويقتصر على نطاق محدّد. إذا فعّلت رابط الطوارئ عبر QR أو NFC، يمكن لأي شخص لديه الرابط رؤية الحقول التي اخترتها. عاينها قبل المشاركة وألغِ الرابط لمنع الوصول مستقبلاً. لا يمكن استرداد النسخ التي سبق أن حفظها الآخرون.'],
        ['طلب الحذف', 'تسجيل طلب الحذف لا يحذف السجلات. لا يقدّم هذا الإصدار خدمة حذف لبيانات مرضى حقيقيين، ولا يضمن موعداً للإنجاز أو مدة للاحتفاظ بالبيانات.'],
        ['حدود الحماية والتشغيل', 'تتحقّق الصفحات المحمية من الحساب والدور والصلاحيات. وقد تساعد سجلات الوصول في المراجعة. هذه ضوابط مطبّقة وليست إثباتاً للخصوصية في بيئة تشغيلية أو لموقع الاستضافة أو للامتثال القانوني.'],
        ['التواصل', 'للاستفسار عن الوصول أو الخصوصية، تواصل عبر مؤسستك مع الشخص الذي منحك حسابك.'],
      ],
    },
    terms: {
      title: 'شروط الاستخدام',
      subtitle: 'استخدامات OneMed وحدوده.',
      sections: [
        ['ليس نصيحة طبية', 'يساعد OneMed المستخدمين المصرّح لهم في العثور على المعلومات ومشاركتها. تُستخدم مخرجات الذكاء الاصطناعي لدعم القرار فقط، ولا تقدّم تشخيصاً أو وصفة ولا تحل محل مختص مؤهّل. تبقى القرارات السريرية مسؤولية المختص المعالج.'],
        ['حالات الطوارئ', 'اتصل بخدمة الطوارئ المحلية إذا احتجت إلى مساعدة عاجلة. تعرض بطاقة الطوارئ المعلومات التي اخترتها فقط ولا تتولّى إرسال فرق الإسعاف. معلومات الإسعافات الأولية ليست بديلاً عن المساعدة المتخصصة.'],
        ['بيانات اصطناعية فقط', 'استخدم بيانات خيالية وحسابات اصطناعية معتمدة. لا تُدخل بيانات مرضى حقيقيين ولا تستخدم OneMed لاتخاذ قرارات سريرية أو تنفيذ طلبات فعلية أو تقديم علاج طارئ.'],
        ['مسؤولية الحساب', 'حافظ على سرية بيانات الدخول والروابط الخاصة. لا تستخدم حساباً لغيرك ولا تشارك معلومات شخص آخر. استفسر من مؤسستك عند الاشتباه في إساءة الاستخدام.'],
        ['التوفّر', 'لم يُتحقّق من صلاحية هذا الإصدار للاستخدام السريري. ولا يضمن استمرارية التوفّر أو سرعة الاستجابة أو الموافقة التنظيمية أو الجاهزية للتشغيل.'],
      ],
    },
    back: 'العودة إلى الصفحة الرئيسية', related: 'معلومات ذات صلة',
  },
} as const;

function LegalPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const { language, copy } = usePublicCopy();
  const lang = LEGAL[language];
  const policy = lang[kind];
  return <PublicFrame kind="reading">
    <article className="public-container public-policy" aria-labelledby="public-policy-heading">
      <header><h1 id="public-policy-heading">{policy.title}</h1><p>{policy.subtitle}</p></header>
      {policy.sections.map(([heading, body]) => <section key={heading}><h2>{heading}</h2><p>{body}</p></section>)}
      <nav aria-label={lang.related}>
        <Link className="btn outline" to="/">{lang.back}</Link>
        <Link to={kind === 'privacy' ? '/terms' : '/privacy'}>{kind === 'privacy' ? copy.terms : copy.privacy}</Link>
      </nav>
    </article>
  </PublicFrame>;
}

export const PrivacyPage = () => <LegalPage kind="privacy"/>;
export const TermsPage = () => <LegalPage kind="terms"/>;
