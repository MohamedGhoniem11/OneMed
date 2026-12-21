import { useTranslation } from 'react-i18next';

const en = {
  title: 'Sign-in PIN', description: 'Ask for a PIN after your password when you sign in. This is an extra check, not a replacement for a passkey or authenticator.',
  on: 'Your sign-in PIN is on.', off: 'Your sign-in PIN is off.',
  enable: 'Set up PIN', change: 'Change PIN', disable: 'Turn off PIN',
  current: 'Current password', pin: 'Sign-in PIN', newPin: 'New PIN', confirm: 'Confirm new PIN',
  hint: 'Use 6 to 12 digits.', mismatch: 'The PINs don’t match.', badPin: 'Enter 6 to 12 digits.',
  warning: 'Saving signs you out on every device. Keep your PIN safe: you’ll need it at your next sign-in.',
  disableWarning: 'Turning off your PIN signs you out on every device. Your other sign-in requirements won’t change.',
  unavailable: 'Couldn’t load your PIN settings.', failed: 'Couldn’t confirm the change. Check your settings before trying again.',
  reauth: 'Your current password wasn’t accepted.', limited: 'Too many attempts. Try again in 15 minutes.',
  stale: 'Your sign-in challenge expired. Cancel and sign in again.', retry: 'Try again',
  wrong: 'That PIN wasn’t accepted.', saved: 'PIN settings saved. Sign in again.', submit: 'Continue', cancel: 'Cancel',
};
const ar: typeof en = {
  title: 'الرمز السري لتسجيل الدخول', description: 'اطلب رمزًا سريًا بعد كلمة المرور عند تسجيل الدخول. هذه خطوة إضافية وليست بديلًا عن مفتاح المرور أو تطبيق المصادقة.',
  on: 'الرمز السري لتسجيل الدخول مفعّل.', off: 'الرمز السري لتسجيل الدخول غير مفعّل.',
  enable: 'إعداد رمز سري', change: 'تغيير الرمز السري', disable: 'إيقاف الرمز السري',
  current: 'كلمة المرور الحالية', pin: 'الرمز السري لتسجيل الدخول', newPin: 'الرمز السري الجديد', confirm: 'تأكيد الرمز السري الجديد',
  hint: 'استخدم من ٦ إلى ١٢ رقمًا.', mismatch: 'الرمزان غير متطابقين.', badPin: 'أدخل من ٦ إلى ١٢ رقمًا.',
  warning: 'سيؤدي الحفظ إلى تسجيل خروجك من جميع الأجهزة. احتفظ برمزك السري، فستحتاج إليه عند تسجيل الدخول مجددًا.',
  disableWarning: 'سيؤدي إيقاف الرمز السري إلى تسجيل خروجك من جميع الأجهزة. لن تتغير متطلبات تسجيل الدخول الأخرى.',
  unavailable: 'تعذّر تحميل إعدادات الرمز السري.', failed: 'تعذّر تأكيد التغيير. تحقق من الإعدادات قبل المحاولة مجددًا.',
  reauth: 'كلمة المرور الحالية غير صحيحة.', limited: 'محاولات كثيرة. حاول مجددًا بعد ١٥ دقيقة.',
  stale: 'انتهت صلاحية محاولة تسجيل الدخول. اضغط على إلغاء ثم سجّل الدخول مجددًا.', retry: 'إعادة المحاولة',
  wrong: 'الرمز السري غير صحيح.', saved: 'حُفظت إعدادات الرمز السري. سجّل الدخول مجددًا.', submit: 'متابعة', cancel: 'إلغاء',
};
export function usePinCopy() {
  const { i18n } = useTranslation();
  return i18n.language.startsWith('ar') ? ar : en;
}
export function pinDigits(input: string): string {
  return input.replace(/[\u0660-\u0669]/g, digit => String(digit.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, digit => String(digit.charCodeAt(0) - 0x6f0)).replace(/[^0-9]/g, '');
}
