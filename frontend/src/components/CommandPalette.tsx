import React, { useId, useMemo, useRef, useState } from 'react';

import { useTranslation } from 'react-i18next';
import { CornerDownLeft, Search } from 'lucide-react';
import type { Role } from '../types';
import { navItemsFor, type NavItem } from './nav';
import { doctorRosterPath } from './roster-search-intent';
import { Kbd, Modal } from './ui';

/** Ctrl/Cmd+K quick switcher: reach any screen for the current role in two keystrokes. */
type Destination = NavItem & { rosterSearch?:boolean };

export function CommandPalette({role,onClose,onNavigate}:{role:Role;onClose:()=>void;onNavigate:(to:string,rosterQuery?:string)=>void}) {
  const [query,setQuery] = useState('');
  const input=useRef<HTMLInputElement>(null);
  const searchId=useId();
  const {t}=useTranslation();
  const results=useMemo(()=>{
    const q=query.trim().toLowerCase();
    return navItemsFor(role).filter(i=>!q || t(i.label).toLowerCase().includes(q) || i.to.toLowerCase().includes(q));
  },[query,role,t]);
  const destinations: Destination[] = [...results, ...(role==='doctor' && query.trim() ? [
    {to:doctorRosterPath,label:'searchPatientRoster',rosterSearch:true,icon:<Search size={16} aria-hidden="true"/>},
  ] : [])];
  const close=()=>{ setQuery(''); onClose(); };
  const go=(item:Destination)=>{ onNavigate(item.to,item.rosterSearch?query:undefined); close(); };
  return <Modal title={t('quickNav')} initialFocusRef={input} onClose={close} footer={<span className="disclaimer"><Kbd>Enter</Kbd> {t('open')} <Kbd>Esc</Kbd> {t('close')}</span>}>
    <div className="palette-search"><label htmlFor={searchId}>{t('searchScreens')}</label>
      <input ref={input} id={searchId} className="input" type="text" enterKeyHint="search" dir="auto" value={query}
      onChange={e=>setQuery(e.target.value)}
      onKeyDown={e=>{
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && destinations[0]) { e.preventDefault(); go(destinations[0]); }
        if (e.key === 'ArrowDown' && destinations.length) {
          e.preventDefault();
          e.currentTarget.closest('.modal')?.querySelector<HTMLElement>('.palette-item')?.focus();
        }
      }}/></div>
    {destinations.length ? <ul className="palette-list" aria-label={t('searchResults')} onKeyDown={e=>{
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const options = Array.from(e.currentTarget.querySelectorAll('button'));
      const index = options.indexOf(document.activeElement as HTMLButtonElement);
      if (index < 0) return;
      e.preventDefault();
      if (e.key === 'ArrowUp' && index === 0) input.current?.focus();
      else options[index + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
    }}>{destinations.map((item,index)=><li key={item.label}><button type="button" className="palette-item" onClick={()=>go(item)}>
      <span className="nav-glyph" aria-hidden="true">{item.icon}</span><span>{t(item.label)}</span>{index===0 && <CornerDownLeft size={13} aria-hidden="true"/>}
    </button></li>)}</ul> : <p className="empty" role="status">{t('noSearchResults')}</p>}
  </Modal>;
}
