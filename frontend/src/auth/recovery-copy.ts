import { useTranslation } from 'react-i18next';

const en = {
  passwordLink:'Create password reset link', pinLink:'Create PIN reset link', account:'Account to recover',
  reason:'Reason for recovery', selectReason:'Choose a reason', forgotten:'Forgotten credential',
  suspected:'Suspected compromise', requested:'Verified owner request', operatorPassword:'Your administrator password',
  passwordHelp:'Verify the account holder first. Only the owner should open the link and choose the new password. No email is sent.',
  pinHelp:'Verify the account holder first. The owner must enter their own current password to remove the old PIN. No email is sent.',
  effect:'The link expires in 30 minutes and replaces any earlier reset link for this account. Sessions end only on completion; other sign-in factors stay in place.',
  pinReady:'PIN reset link ready', pinCopy:'Copy PIN reset link', pinTitle:'Reset your sign-in PIN',
  pinOwnerHelp:'Enter your current account password to remove the old PIN. Then sign in and choose a new PIN in Settings. Your other sign-in methods are unchanged.',
  ownerPassword:'Your current password', remove:'Remove old PIN', removed:'Old PIN removed',
  removedNext:'Sign in with your password, then open Settings to set up a new sign-in PIN.',
  incorrect:'The current password was not accepted. Enter it again.',
  limited:'Too many attempts. Wait before trying again.',
  ineligible:'Cannot issue this link. Check that the account is active and eligible; PIN recovery requires an existing PIN.',
  conflict:'The reset cannot be completed now. Ask a system administrator to check the account before trying again.',
  failed:'The change was not confirmed. Check the account before issuing another link.',
  signedOut:'Your administrator session has expired. Sign in again.',
  formHelp:'Forgot your password or PIN?', help:'Ask a OneMed system administrator to verify your identity and provide a private, one-time reset link. Never share your password or PIN.',
  selfHelp:'To recover a system administrator account, a different active system administrator must issue the link.',
};
const ar: Record<keyof typeof en,string> = {
  passwordLink:'إنشاء رابط لإعادة تعيين كلمة المرور', pinLink:'إنشاء رابط لإعادة تعيين رمز الدخول', account:'الحساب المطلوب استرداده',
  reason:'سبب الاسترداد', selectReason:'اختر السبب', forgotten:'نسيان كلمة المرور أو الرمز', suspected:'اشتباه في اختراق الحساب', requested:'طلب من صاحب الحساب بعد التحقق من هويته',
  operatorPassword:'كلمة مرور حسابك كمسؤول', passwordHelp:'تحقّق من هوية صاحب الحساب أولًا. هو فقط من يفتح الرابط ويختار كلمة المرور الجديدة. لن يُرسل بريد إلكتروني.',
  pinHelp:'تحقّق من هوية صاحب الحساب أولًا. عليه إدخال كلمة مروره الحالية لإزالة رمز الدخول القديم. لن يُرسل بريد إلكتروني.',
  effect:'تنتهي صلاحية الرابط بعد ٣٠ دقيقة ويحلّ محلّ أي رابط استرداد سابق لهذا الحساب. لا تُنهى الجلسات إلا عند إتمام الاسترداد، وتبقى وسائل التحقق الأخرى مفعّلة.',
  pinReady:'رابط إعادة تعيين رمز الدخول جاهز', pinCopy:'نسخ رابط إعادة تعيين رمز الدخول', pinTitle:'إعادة تعيين رمز الدخول',
  pinOwnerHelp:'أدخل كلمة مرور حسابك الحالية لإزالة رمز الدخول القديم. بعد ذلك سجّل الدخول واختر رمزًا جديدًا من الإعدادات. لن تتغير وسائل التحقق الأخرى.',
  ownerPassword:'كلمة مرورك الحالية', remove:'إزالة رمز الدخول القديم', removed:'تمت إزالة رمز الدخول القديم',
  removedNext:'سجّل الدخول بكلمة المرور ثم افتح الإعدادات لتعيين رمز دخول جديد.',
  incorrect:'كلمة المرور الحالية غير صحيحة. أدخلها مرة أخرى.', limited:'محاولات كثيرة. انتظر قليلًا قبل المحاولة مرة أخرى.',
  ineligible:'تعذّر إنشاء الرابط. تأكّد من أن الحساب نشط ومؤهل. لا يمكن استرداد رمز دخول غير مُعدّ مسبقًا.',
  conflict:'تعذّر إتمام الاسترداد الآن. اطلب من مسؤول النظام التحقق من الحساب قبل المحاولة مرة أخرى.',
  failed:'لم نتمكّن من تأكيد التغيير. تحقّق من الحساب قبل إنشاء رابط آخر.', signedOut:'انتهت جلسة المسؤول. سجّل الدخول مرة أخرى.',
  formHelp:'نسيت كلمة المرور أو رمز الدخول؟', help:'تواصل مع مسؤول نظام ون ميد للتحقق من هويتك واستلام رابط استرداد خاص يُستخدم مرة واحدة. لا تشارك كلمة المرور أو رمز الدخول مع أي شخص.',
  selfHelp:'لاسترداد حساب مسؤول النظام، يجب أن يُصدر مسؤول نظام آخر نشط الرابط.',
};
export function useRecoveryCopy() {
  const { i18n } = useTranslation();
  return i18n.language?.startsWith('ar') ? ar : en;
}
