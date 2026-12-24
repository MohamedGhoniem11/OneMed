import { SecretInput } from '../../components/SecretInput';
import { useState } from 'react';
import { Field } from '../../components/ui';
import { type Facility, type StaffRole } from './staff-registration-api';
import { useFacilityCopy } from './facility-copy';

export const blankFacility: Facility = { nameEn:'', nameAr:'', city:'', address:'', licenseNumber:'' };
export function FacilityFields({role, value, set}:{role: StaffRole; value:Facility; set:(v:Facility)=>void}) {
  const c = useFacilityCopy();
  const f=(key:keyof Facility,label:string, max:number,dir:'auto'|'ltr'|'rtl'='auto',optional=false)=>
    <Field key={key} label={label} hint={key === 'hours' ? c.hoursHint : undefined}>
      <input className="input" name={'facility-'+key} dir={dir} maxLength={max} required={!optional} value={value[key] || ''}
        onChange={e=>set({...value,[key]: e.target.value})}/>
    </Field>;
  return <fieldset className="staff-request-fields"><legend>{c.facility}</legend><p className="hint">{c.newHint}</p>
    {f('nameEn',c.enName,120,'ltr')}{f('nameAr',c.arName,120,'rtl')}{f('city',c.city,60)}{f('address',c.address,200)}
    {f('licenseNumber',c.license,48)}{role==='pharmacy' && f('hours',c.hours,100,'ltr',true)}
    <p className="hint">{c.pending}</p>
  </fieldset>;
}
export function TemporaryActivationInput({value,set,onToggle}:{value:string;set:(s:string)=>void;onToggle?:(v:boolean)=>void}) {
  const c=useFacilityCopy();
  const [enabled,enable]=useState(false);
  return <div><label><input type="checkbox" checked={enabled} onChange={e=>{enable(e.target.checked);onToggle?.(e.target.checked);if(!e.target.checked)set('');}}/> {c.trOptional}</label>
    {enabled && <Field label={c.trAdmin} hint={c.trHint}><SecretInput className="input" dir="ltr" name="temporaryPassword"
      autoComplete="new-password" required minLength={12} maxLength={100} value={value} onChange={e=>set(e.target.value)}/></Field>}
  </div>;
}
