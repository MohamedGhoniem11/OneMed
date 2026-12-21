import { useTranslation } from 'react-i18next';

const en = {
  title: 'Password',
  description: 'Change the password you use to sign in to OneMed.',
  open: 'Change password',
  current: 'Current password',
  next: 'New password',
  confirm: 'Confirm new password',
  hint: 'Use 12 to 100 characters (up to 256 bytes). You can use spaces between words.',
  warning: 'Changing your password signs you out on all devices. Any PIN, passkeys, or authenticator you already use stay the same.',
  save: 'Update password',
  cancel: 'Cancel',
  saving: 'Updating password…',
  required: 'Enter your current password.',
  policy: 'Use 12 to 100 characters (up to 256 bytes) and no control characters.',
  spaces: 'Remove any spaces at the start or end of the new password.',
  different: 'Choose a password different from your current password.',
  mismatch: 'The new passwords don’t match.',
  incorrect: 'Your current password wasn’t accepted.',
  expired: 'Your session couldn’t be verified. Sign in again and return to Settings.',
  conflict: 'Your account security settings changed. Sign in again before trying again.',
  limited: 'Too many attempts. Wait before trying again.',
  rejected: 'The new password wasn’t accepted. Check the requirements and try again.',
  uncertain: 'We couldn’t confirm whether your password changed. If you can’t sign in, contact your OneMed administrator.',
  saved: 'Password changed. Sign in with your new password.',
};

const ar: typeof en = {
  title: 'كلمة المرور',
  description: 'غيّر كلمة المرور التي تستخدمها لتسجيل الدخول إلى ون ميد.',
  open: 'تغيير كلمة المرور',
  current: 'كلمة المرور الحالية',
  next: 'كلمة المرور الجديدة',
  confirm: 'تأكيد كلمة المرور الجديدة',
  hint: 'استخدم من ١٢ إلى ١٠٠ حرف (بحد أقصى ٢٥٦ بايت). يمكنك استخدام المسافات بين الكلمات.',
  warning: 'يؤدي تغيير كلمة المرور إلى تسجيل خروجك من جميع الأجهزة. لن يتغير رمز تسجيل الدخول أو مفاتيح المرور أو تطبيق المصادقة الذي تستخدمه.',
  save: 'تحديث كلمة المرور',
  cancel: 'إلغاء',
  saving: 'جارٍ تحديث كلمة المرور…',
  required: 'أدخل كلمة المرور الحالية.',
  policy: 'استخدم من ١٢ إلى ١٠٠ حرف (بحد أقصى ٢٥٦ بايت) دون محارف تحكّم.',
  spaces: 'أزل المسافات من بداية كلمة المرور الجديدة ونهايتها.',
  different: 'اختر كلمة مرور مختلفة عن كلمة مرورك الحالية.',
  mismatch: 'كلمتا المرور الجديدتان غير متطابقتين.',
  incorrect: 'لم تُقبل كلمة المرور الحالية.',
  expired: 'تعذّر التحقق من جلستك. سجّل الدخول مرة أخرى ثم عُد إلى الإعدادات.',
  conflict: 'تغيّرت إعدادات أمان حسابك. سجّل الدخول مرة أخرى قبل إعادة المحاولة.',
  limited: 'محاولات كثيرة. انتظر قليلًا قبل أن تحاول مرة أخرى.',
  rejected: 'لم تُقبل كلمة المرور الجديدة. راجع المتطلبات ثم حاول مرة أخرى.',
  uncertain: 'تعذّر تأكيد تغيير كلمة المرور. إذا لم تتمكن من تسجيل الدخول، فتواصل مع مسؤول حسابك في ون ميد.',
  saved: 'تم تغيير كلمة المرور. سجّل الدخول بكلمة المرور الجديدة.',
};

export function usePasswordChangeCopy() {
  const { i18n } = useTranslation();
  return i18n.language.startsWith('ar') ? ar : en;
}
