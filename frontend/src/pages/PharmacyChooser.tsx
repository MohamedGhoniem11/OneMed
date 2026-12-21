import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Crosshair, Map, MapPin, MessageSquare, Search, Star, Store } from 'lucide-react';
import * as api from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { ConfirmDialog, Empty, Switch } from '../components/ui';
import type { Coordinates, FulfillmentOrder, PharmacyDirectoryEntry } from '../types';
import { LoadState, useRefresh } from './messages';
import { usePatientRxCopy } from './patient-rx-copy';
import { usePatientRxActions } from './patient-rx-actions';
import './patient-pharmacy.css';

const loadPreference=()=>api.preferredPharmacy();

function usePharmacyLocation() {
  const [enabled,setEnabled]=useState(false);
  const [coords,setCoords]=useState<Coordinates>();
  const [unavailable,setUnavailable]=useState(false);
  const attempt=useRef(0);
  useEffect(()=>()=>{attempt.current++;},[]);
  const toggle=()=>{
    const latest=++attempt.current;
    if(enabled) {setEnabled(false);setCoords(undefined);setUnavailable(false);return;}
    if(!navigator.geolocation) {setUnavailable(true);return;}
    setEnabled(true);
    setUnavailable(false);
    navigator.geolocation.getCurrentPosition(position=>{
      if(attempt.current!==latest) return;
      const {latitude:lat,longitude:lng}=position.coords;
      if(Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180) setCoords({lat,lng});
      else {setEnabled(false);setUnavailable(true);}
    },()=>{
      if(attempt.current!==latest) return;
      setEnabled(false);
      setCoords(undefined);
      setUnavailable(true);
    },{timeout:8000,enableHighAccuracy:false,maximumAge:0});
  };
  return {enabled,coords,unavailable,toggle};
}

function mapHref(pharmacy?:PharmacyDirectoryEntry,city?:string) {
  // Never use the search box, patient location, prescription or account identifiers.
  const parts=pharmacy?[pharmacy.name,pharmacy.address,pharmacy.city]:['pharmacy',city || 'Egypt'];
  return 'https://www.openstreetmap.org/search?query='+encodeURIComponent(parts.filter(Boolean).join(', '));
}

function DirectoryCard({pharmacy,order,preferred,highlighted,locationOn,busy,preferenceBusy,onChoose,onChat,onPreference}:{
  pharmacy:PharmacyDirectoryEntry;order?:FulfillmentOrder;preferred:boolean;highlighted:boolean;
  locationOn:boolean;busy:boolean;preferenceBusy:boolean;
  onChoose:()=>void;onChat:()=>void;onPreference:()=>void;
}) {
  const {copy,language}=usePatientRxCopy();
  const same=pharmacy.id===order?.pharmacy?.id;
  const canChoose=order && (!order.assignmentId ? !order.orderStatus && !order.pharmacy : order.canChangePharmacy);
  const distance=locationOn && typeof pharmacy.distanceKm==='number' && Number.isFinite(pharmacy.distanceKm)
    ? new Intl.NumberFormat(language,{maximumFractionDigits:1}).format(pharmacy.distanceKm) : null;
  const label=pharmacy.open===true?copy.open:pharmacy.open===false?copy.closed:copy.unknown;
  return <article className={'rx-directory-card'+(same||highlighted?' rx-directory-selected':'')} data-testid="pharmacy-card">
    <div className="rx-directory-info">
      <span className="rx-business-thumb" aria-hidden="true"><Store size={29}/></span>
      <div className="rx-business-copy">
        <h2 dir="auto">{pharmacy.name}</h2>
        <p dir="auto">{[pharmacy.address,pharmacy.city].filter(Boolean).join(' · ')}</p>
        {distance && <p className="rx-distance"><MapPin size={15} aria-hidden="true"/> <bdi>{distance}</bdi> {copy.locationDistance}</p>}
        <p className={pharmacy.open===false?'rx-hours rx-hours-closed':'rx-hours'}>
          {pharmacy.hours?<>{copy.hours}: <bdi dir="auto">{pharmacy.hours}</bdi></>:copy.unknown}
        </p>
      </div>
      <div className="rx-business-status">
        <span className={'rx-open-pill '+(pharmacy.open===true?'rx-open':pharmacy.open===false?'rx-closed':'rx-unknown')}>{label}</span>
        <button type="button" className="btn sm outline rx-preference" aria-pressed={preferred}
          aria-label={preferred?copy.removePreferred:copy.setPreferred} title={preferred?copy.preferred:copy.setPreferred}
          disabled={busy||preferenceBusy} onClick={onPreference}><Star size={17} fill={preferred?'currentColor':'none'} aria-hidden="true"/></button>
      </div>
    </div>
    <footer className="rx-directory-footer">
      {same && <small>{copy.currentPharmacy}</small>}
      {same||canChoose ? <button type="button" className={'btn '+(same||highlighted?'primary':'outline')}
        disabled={busy||Boolean(same&&!order?.conversationId)} onClick={same?onChat:onChoose}>
        <MessageSquare size={18} aria-hidden="true"/> {order?.assignmentId&&!same?copy.switchChat:copy.chat}
      </button> : <small>{copy.orderLocked}</small>}
    </footer>
  </article>;
}

function PharmacyChooserContent({id}: {id:string}) {
  const {copy}=usePatientRxCopy();
  const [search,setSearch]=useState('');
  const [onlyOpen,setOnlyOpen]=useState(false);
  const [preferenceBusy,setPreferenceBusy]=useState(false);
  const [preferenceError,setPreferenceError]=useState(false);
  const [savedPreference,setSavedPreference]=useState<{pharmacyId:string|null}>();
  const geo=usePharmacyLocation();
  const directoryRequest=useRef<AbortController>();
  useEffect(()=>()=>{directoryRequest.current?.abort();},[geo.coords]);
  const loadDirectory=useCallback(()=>{
    directoryRequest.current?.abort();
    const controller=new AbortController();
    directoryRequest.current=controller;
    return api.pharmacyDirectory({location:geo.coords,signal:controller.signal});
  },[geo.coords]);
  const loadOrder=useCallback(()=>api.getFulfillmentOrder(id),[id]);
  const directory=useRefresh(loadDirectory,0);
  const order=useRefresh(loadOrder,0);
  const preference=useRefresh(loadPreference,0);
  const actions=usePatientRxActions(order.refresh);
  const current=order.error?undefined:order.data;
  const visible=(directory.data||[]).filter(p=>(!onlyOpen||p.open===true) &&
    [p.name,p.address,p.city].join(' ').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  if (!geo.coords) visible.sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  const currentBusiness=visible.find(p=>p.id===current?.pharmacy?.id);
  const mapUrl=mapHref(actions.selection?.pharmacy||currentBusiness,visible[0]?.city);
  const selected=actions.selection;
  const switching=Boolean(selected?.assignmentId);
  const preferredId=(savedPreference||preference.data)?.pharmacyId;
  const savePreference=async(pharmacy:PharmacyDirectoryEntry)=>{
    if(preferenceBusy||!directory.online) return;
    setPreferenceBusy(true);
    setPreferenceError(false);
    try {setSavedPreference(await api.setPreferredPharmacy(pharmacy.id===preferredId?null:pharmacy.id));}
    catch {setPreferenceError(true);}
    finally {setPreferenceBusy(false);}
  };
  return <section className="rx-chooser" aria-labelledby="rx-chooser-title">
    <header className="rx-chooser-header">
      <div className="rx-chooser-title-row">
        <div><h1 id="rx-chooser-title">{copy.chooser}</h1><p>{copy.chooserSubtitle}</p></div>
        <a className="rx-map-shortcut" href={mapUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label={copy.mapShortcut}>
          <Map size={22} aria-hidden="true"/>
        </a>
      </div>
      {!!current?.items.length && <ul className="rx-chooser-medicines" aria-label={copy.title}>
        {current.items.map((item,i)=><li className="rx-pill" key={i}><bdi dir="auto">{[item.name,item.dosage].filter(Boolean).join(' ')}</bdi></li>)}
      </ul>}
      <Switch className="rx-location-row" control="button" label={copy.useLocation} checked={geo.enabled}
        onChange={geo.toggle} icon={<Crosshair size={23} aria-hidden="true"/>}/>
      {geo.enabled && !geo.coords && <p className="muted" role="status">{copy.waitingLocation}</p>}
      {geo.unavailable && <p className="alert amber" role="status">{copy.locationUnavailable}</p>}
      <p className="rx-location-note">{copy.inAppOnly}</p>
    </header>
    <div className="rx-chooser-main">
      <div className="rx-filter-toolbar">
        <label className="rx-search">
          <span>{copy.searchPharmacy}</span>
          <span className="rx-search-field"><Search size={17} aria-hidden="true"/>
            <input type="search" className="input" value={search} onChange={e=>setSearch(e.target.value)}
              autoComplete="off" enterKeyHint="search" dir="auto"/>
          </span>
        </label>
        <button type="button" className="btn sm outline" aria-pressed={onlyOpen} onClick={()=>setOnlyOpen(value=>!value)}>{copy.openOnly}</button>
      </div>
      <LoadState {...order}/>
      <LoadState {...directory} error={directory.error?copy.unavailable:''}/>
      {preferenceError && <p className="alert red" role="alert">{copy.orderUnavailable}</p>}
      {actions.issue && <p className="alert red" role="alert">{copy[actions.issue.key]}</p>}
      <div className="rx-directory-list">
        {visible.map(pharmacy=><DirectoryCard key={pharmacy.id} pharmacy={pharmacy} order={current} preferred={pharmacy.id===preferredId}
          highlighted={selected?.pharmacy.id===pharmacy.id} locationOn={Boolean(geo.coords)}
          busy={actions.busy||!directory.online||!current} preferenceBusy={preferenceBusy}
          onPreference={()=>void savePreference(pharmacy)} onChat={()=>actions.openChat(id)}
          onChoose={()=>{if(current)actions.begin({id,pharmacy,assignmentId:current.assignmentId});}}/>)}
      </div>
      {directory.data && !visible.length && <Empty message={copy.noPharmacies}/>}
    </div>
    <footer className="rx-chooser-map">
      <a className="btn navy" href={mapUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        <MapPin size={20} aria-hidden="true"/> {copy.map}
      </a>
    </footer>
    {selected && <ConfirmDialog title={switching?copy.switchTitle:copy.shareTitle} variant="primary"
      message={selected.pharmacy.name+' — '+(switching?copy.switchMessage:copy.shareMessage)}
      confirmLabel={switching?copy.switchConfirm:copy.shareConfirm} busy={actions.busy} onClose={actions.close} onConfirm={actions.confirm}/>}
  </section>;
}

export function PharmacyChooser() {
  const {prescriptionId}=useParams();
  const {session}=useAuth();
  if (!prescriptionId||session?.user.role!=='patient') return null;
  return <PharmacyChooserContent key={session.user.uid+':'+prescriptionId} id={prescriptionId}/>;
}
