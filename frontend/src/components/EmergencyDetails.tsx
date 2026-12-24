import { AlertTriangle, Bot, Droplet, HeartPulse, Phone } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeFullName, validFullName } from '../../../shared/person-names.js';
import { medicalIdCopy, responderLanguage } from './medical-id-copy';
import './emergency-details.css';

interface EmergencyContact {
  name?: string | null;
  phone?: string | null;
  relationship?: string | null;
}

export interface EmergencyDetailsData {
  sharedName?: { en?: string; ar?: string } | null;
  initials?: string | null;
  bloodGroup?: string | null;
  allergies?: string[] | null;
  chronicConditions?: string[] | null;
  medications?: string[] | null;
  emergencyContacts?: EmergencyContact[] | null;
  primaryPhysician?: string | null;
  primaryPhysicianPhone?: string | null;
}

export function emergencyCallNumber(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9]{2,6}$/.test(value) ? value : null;
}

function publicPhone(value: unknown): string | null {
  return typeof value === 'string' && /^(?:\+[1-9][0-9]{6,14}|[0-9]{7,15})$/.test(value) ? value : null;
}

function nonblank(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asList(items: unknown): string[] {
  return Array.isArray(items) ? items.map(nonblank).filter((x): x is string => x !== null) : [];
}

function CallAction({number, label, preview, urgent = false, children}: {
  number: string; label?: string; preview: boolean; urgent?: boolean; children: ReactNode;
}) {
  const className = 'btn medical-id__call ' + (urgent ? 'medical-id__call--urgent' : 'outline');
  const content = <><Phone size={16} aria-hidden="true"/>{children}</>;
  return preview
    ? <span className={className}>{content}</span>
    : <a className={className} href={'tel:' + number} aria-label={label}>{content}</a>;
}

export function EmergencyAssistantLaunch({preview = false, onClick}: {preview?: boolean; onClick?: () => void}) {
  const { t } = useTranslation();
  const content = <><Bot size={18} aria-hidden="true"/>{t('askAi')}</>;
  return preview
    ? <span className="btn outline medical-id__assistant">{content}</span>
    : <button type="button" className="btn outline medical-id__assistant" onClick={onClick}>{content}</button>;
}

export function EmergencyDetails({visible, preview = false, emergencyNumber}: {
  visible: EmergencyDetailsData; preview?: boolean; emergencyNumber?: string;
}) {
  const { i18n } = useTranslation();
  const language = responderLanguage(i18n.language);
  const copy = medicalIdCopy[language];
  const titleId = useId();
  const Title = preview ? 'h3' : 'h1';
  const Heading = preview ? 'h4' : 'h2';
  const number = emergencyCallNumber(emergencyNumber);
  const bloodType = typeof visible.bloodGroup === 'string' && /^(?:A|B|AB|O)[+-]$/.test(visible.bloodGroup) ? visible.bloodGroup : null;
  const spellings = (language === 'ar' ? ['ar', 'en'] as const : ['en', 'ar'] as const).flatMap(lang => {
    const value = visible.sharedName?.[lang];
    return typeof value === 'string' && validFullName(value, lang) ? [{lang, value:normalizeFullName(value)}] : [];
  });
  const postedInitials = nonblank(visible.initials);
  const initials = postedInitials && /^\p{L}(?:\.\p{L})?$/u.test(postedInitials) ? postedInitials : null;
  const allergies = asList(visible.allergies);
  const conditions = asList(visible.chronicConditions);
  const medicines = asList(visible.medications);
  const contacts = (Array.isArray(visible.emergencyContacts) ? visible.emergencyContacts : [])
    .map(contact => ({name:nonblank(contact?.name), phone:publicPhone(contact?.phone), relationship:nonblank(contact?.relationship)}))
    .filter(contact => contact.name || contact.phone);
  const physician = nonblank(visible.primaryPhysician);
  const physicianPhone = publicPhone(visible.primaryPhysicianPhone);

  const panel = (id: string, title: string, children: ReactNode, critical = false) =>
    <section className={`medical-id__panel${critical ? ' medical-id__panel--critical' : ''}`} aria-labelledby={`${titleId}-${id}`}>
      <Heading id={`${titleId}-${id}`}>{critical && <AlertTriangle size={20} aria-hidden="true"/>}{title}</Heading>
      {children}
    </section>;

  const tags = (items: string[]) => <ul className="medical-id__tags">{items.map((item, index) =>
    <li key={index}><bdi>{item}</bdi></li>)}</ul>;

  const person = (role: string, name: string | null, relationship: string | null, phone: string | null) =>
    <div className="medical-id__person">
      <div>
        {(name || relationship) && <strong><bdi>{name || relationship}</bdi></strong>}
        {name && relationship && <span><bdi>{relationship}</bdi></span>}
      </div>
      {phone && <CallAction number={phone} preview={preview} label={`${copy.call} ${name || role}`}>{copy.call}</CallAction>}
    </div>;

  return <div className="medical-id">
    <header className="medical-id__banner">
      <div className="medical-id__identity">
        <Title className="medical-id__badge"><HeartPulse size={20} aria-hidden="true"/>{copy.title}</Title>
        {spellings.length > 0 && <p className="medical-id__shared-name" translate="no">
          <span className="medical-id__initials-label">{copy.patientName}</span>
          {spellings.map(({lang, value}) => <bdi key={lang} lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>{value}</bdi>)}
        </p>}
        {spellings.length === 0 && initials && <p className="medical-id__initials"><span className="medical-id__initials-label">{copy.initials}</span><bdi dir="auto">{initials}</bdi></p>}
        <p className="medical-id__note">{copy.shared}</p>
      </div>
      {bloodType && <div className="medical-id__blood">
        <Droplet size={24} aria-hidden="true"/>
        <span>{copy.blood}</span>
        <strong><bdi dir="ltr">{bloodType}</bdi></strong>
      </div>}
      {number && <CallAction number={number} preview={preview} urgent>{copy.callNumber} <bdi dir="ltr">{number}</bdi></CallAction>}
    </header>
    {allergies.length > 0 && panel('allergies', copy.allergies, tags(allergies), true)}
    {conditions.length > 0 && panel('conditions', copy.conditions, tags(conditions))}
    {medicines.length > 0 && panel('medications', copy.medicines, tags(medicines))}
    {contacts.length > 0 && panel('contacts', copy.contacts, contacts.map((contact,index) =>
      <div className="medical-id__person-row" key={index}>{person(copy.contact, contact.name, contact.relationship, contact.phone)}</div>))}
    {(physician || physicianPhone) && panel('physician', copy.physician, person(copy.physician, physician, null, physicianPhone))}
  </div>;
}
