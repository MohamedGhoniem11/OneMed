import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import * as api from '../api/client';
import type { PharmacyProfile as OwnProfile } from '../types';
import { Badge, Card, Field, PageHead, Skeleton } from '../components/ui';
import './pharmacy-workspace.css';

type Draft = { address: string; city: string; phone: string; hours: string; lat: string; lng: string };
function profileDraft(profile: OwnProfile): Draft {
  return {
    address: profile.address, city: profile.city, phone: profile.phone, hours: profile.hours,
    lat: String(profile.location?.lat ?? ''), lng: String(profile.location?.lng ?? ''),
  };
}

export function PharmacyProfile() {
  const { t } = useTranslation();
  const [version, setVersion] = useState(0);
  const [profile, setProfile] = useState<OwnProfile>();
  const [draft, setDraft] = useState<Draft>();
  const [loadError, setLoadError] = useState(false);
  const [feedback, setFeedback] = useState<'saved' | 'nameConflict' | 'saveError' | 'locationError' | null>(null);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);

  useEffect(() => {
    let live = true;
    setLoadError(false);
    void api.getPharmacyProfile().then(loaded => {
      if (live) { setProfile(loaded); setDraft(profileDraft(loaded)); }
    }).catch(() => { if (live) setLoadError(true); });
    return () => { live = false; };
  }, [version]);

  const edit = (key: keyof Draft, value: string) => {
    setDraft(current => current && { ...current, [key]: value });
    setFeedback(null);
  };
  const initial = profile && profileDraft(profile);
  const save = async () => {
    if (!initial || !draft || writing.current) return;
    const coordsChanged = draft.lat !== initial.lat || draft.lng !== initial.lng;
    const lat = Number(draft.lat), lng = Number(draft.lng);
    const clearLocation = !draft.lat.trim() && !draft.lng.trim();
    if (coordsChanged && !clearLocation && (!draft.lat.trim() || !draft.lng.trim() ||
      !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)) {
      setFeedback('locationError');
      return;
    }
    const address = draft.address.trim(), city = draft.city.trim(), phone = draft.phone.trim(), hours = draft.hours.trim();
    const patch = {
      ...(address !== initial.address ? { address } : {}),
      ...(city !== initial.city ? { city } : {}),
      ...(phone !== initial.phone ? { phone } : {}),
      ...(hours !== initial.hours ? { hours } : {}),
      ...(coordsChanged ? { location: clearLocation ? null : { lat, lng } } : {}),
    };
    if (!Object.keys(patch).length) return;
    writing.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await api.savePharmacyProfile(patch);
      setProfile(result);
      setDraft(profileDraft(result));
      setFeedback('saved');
    } catch (error) {
      setFeedback(error instanceof api.ApiError && error.status === 409 ? 'nameConflict' : 'saveError');
    } finally {
      setBusy(false);
      writing.current = false;
    }
  };
  const changed = draft && initial && (draft.address.trim() !== initial.address || draft.city.trim() !== initial.city ||
    draft.phone.trim() !== initial.phone || draft.hours.trim() !== initial.hours ||
    draft.lat !== initial.lat || draft.lng !== initial.lng);

  return <div className="pharmacy-workspace pharmacy-profile">
    <PageHead title={t('settings')} subtitle={t('pharmacySettingsSubtitle')} actions={
      <Link className="btn outline" to="/app/pharmacy">{t('inbox')}</Link>
    }/>
    {loadError && <div className="alert red" role="alert">{t('pharmacyStaff.profileError')}{' '}
      <button type="button" className="btn outline" onClick={() => setVersion(n => n + 1)}>{t('retry')}</button>
    </div>}
    {!loadError && !draft && <div role="status" aria-busy="true">
      <span className="sr-only">{t('loading')}</span><Skeleton lines={3}/>
    </div>}
    {profile && draft && <form onSubmit={event => { event.preventDefault(); void save(); }} aria-busy={busy}>
      <div className="grid cols-2">
        <Card title={t('pharmacyDetails')}>
          <Field label={t('name')} hint={t('pharmacyStaff.nameLocked')}>
            <input className="input" dir="auto" value={profile.name} readOnly/>
          </Field>
          <Field label={t('address')}>
            <input className="input" dir="auto" value={draft.address} onChange={event => edit('address', event.target.value)}
              maxLength={200} required disabled={busy}/>
          </Field>
          <Field label={t('city')}>
            <input className="input" dir="auto" value={draft.city} onChange={event => edit('city', event.target.value)}
              maxLength={60} required disabled={busy}/>
          </Field>
          <Field label={t('phoneNumber')} hint={t('pharmacyStaff.phoneHint')}>
            <input className="input" dir="ltr" type="tel" value={draft.phone} onChange={event => edit('phone', event.target.value)}
              maxLength={24} disabled={busy}/>
          </Field>
        </Card>
        <Card title={t('gpsHours')}>
          <Field label={t('operatingHours')} hint={t('pharmacyStaff.hoursHint')}>
            <input className="input" dir="ltr" value={draft.hours} onChange={event => edit('hours', event.target.value)}
              maxLength={100} disabled={busy}/>
          </Field>
          <p className="pharmacy-profile-status"><Badge tone={profile.open === true ? 'green' : profile.open === false ? 'gray' : 'amber'}>
            {t(profile.open === true ? 'pharmacyStaff.open' : profile.open === false ? 'pharmacyStaff.currentlyClosed'
              : 'pharmacyStaff.hoursUnknown')}</Badge></p>
          <div className="grid cols-2">
            <Field label={t('latitude')} hint={t('pharmacyStaff.locationHint')}>
              <input className="input" dir="ltr" type="number" step="any" min={-90} max={90} value={draft.lat}
                onChange={event => edit('lat', event.target.value)} disabled={busy}/>
            </Field>
            <Field label={t('longitude')}>
              <input className="input" dir="ltr" type="number" step="any" min={-180} max={180} value={draft.lng}
                onChange={event => edit('lng', event.target.value)} disabled={busy}/>
            </Field>
          </div>
        </Card>
      </div>
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={!changed || busy} aria-busy={busy}>{t('save')}</button>
        {feedback && <p role={feedback === 'saved' ? 'status' : 'alert'} className={feedback === 'saved' ? 'hint' : 'error'}>
          {t(feedback === 'saved' ? 'saved' : 'pharmacyStaff.' + feedback)}</p>}
      </div>
    </form>}
  </div>;
}
