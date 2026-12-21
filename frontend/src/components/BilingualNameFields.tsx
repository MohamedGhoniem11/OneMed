import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { MAX_FULL_NAME, validFullName } from '../../../shared/person-names.js';
import { Field } from './ui';
import './bilingual-name-fields.css';

export type NameDraft = { nameEn: string; nameAr: string };
const fields = [
  { key:'nameEn', label:'fullNameEnglish', lang:'en', dir:'ltr', error:'invalidEnglishName' },
  { key:'nameAr', label:'fullNameArabic', lang:'ar', dir:'rtl', error:'invalidArabicName' },
] as const;

export function nameErrors(names: NameDraft, t: TFunction): Record<string,string> {
  const errors: Record<string,string> = {};
  for (const {key, label, lang, error} of fields) {
    if (!names[key]?.trim()) errors[key] = t('fieldRequiredNamed', { field:t(label) });
    else if (!validFullName(names[key], lang)) errors[key] = t(error);
  }
  return errors;
}

export function BilingualNameFields({ values, onChange, errors, required = true, hint }: {
  values: NameDraft; onChange: (key: keyof NameDraft, value: string) => void;
  errors: Record<string,string>; required?: boolean; hint?: string;
}) {
  const {t} = useTranslation();
  const hintId = useId();
  return <fieldset className="bilingual-names" aria-describedby={hintId}>
    <legend>{t('accountFullName')}</legend>
    <p className="bilingual-names-hint" id={hintId}>{hint ?? t('bothNamesHint')}</p>
    <div className="bilingual-names-grid">
      {fields.map(({key, label, lang, dir}) => <Field key={key} label={t(label)} error={errors[key]}>
        <input className={'input' + (errors[key] ? ' invalid' : '')} name={key} dir={dir} lang={lang}
          autoComplete={'section-onemed' + lang + ' name'} autoCapitalize="words" spellCheck={false}
          maxLength={MAX_FULL_NAME} required={required} value={values[key]} onChange={e=>onChange(key,e.target.value)}/>
      </Field>)}
    </div>
  </fieldset>;
}
