import { useEffect, useId, useState, type InputHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff } from 'lucide-react';
import './secret-input.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { secretKind?: 'password' | 'pin' };

/** The real input keeps its id, label, constraints and password-manager hints. Never store its value here. */
export function SecretInput({ id, secretKind='password', ...props }: Props) {
  const generated = useId();
  const inputId = id || 'secret-' + generated;
  const { i18n } = useTranslation();
  const arabic = i18n.language?.startsWith('ar');
  const [shown, setShown] = useState(false);
  const visible = shown && !props.disabled && !props.readOnly;
  useEffect(() => {
    if (!props.value || props.disabled || props.readOnly) setShown(false);
  }, [props.value, props.disabled, props.readOnly]);
  useEffect(() => {
    const conceal = () => { if (document.visibilityState === 'hidden') setShown(false); };
    const leave = () => setShown(false);
    document.addEventListener('visibilitychange', conceal);
    window.addEventListener('pagehide', leave);
    return () => { document.removeEventListener('visibilitychange', conceal); window.removeEventListener('pagehide', leave); };
  }, []);
  const label = secretKind === 'pin'
    ? (arabic ? (visible ? 'إخفاء رمز الدخول' : 'إظهار رمز الدخول') : (visible ? 'Hide PIN' : 'Show PIN'))
    : (arabic ? (visible ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور') : (visible ? 'Hide password' : 'Show password'));
  return <span className="secret-input">
    <input spellCheck={false} autoCapitalize="none" autoCorrect="off" {...props} id={inputId} type={visible ? 'text' : 'password'}/>
    <button type="button" className="secret-input__toggle" aria-label={label} title={label} aria-controls={inputId}
      disabled={props.disabled || props.readOnly} onClick={() => setShown(value => !value)}>
      {visible ? <EyeOff size={20} aria-hidden="true"/> : <Eye size={20} aria-hidden="true"/>}
    </button>
  </span>;
}
