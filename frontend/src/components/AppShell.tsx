import { SignInPinRecommendation } from '../auth/AuthenticatorSettings';
import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bell, ChevronDown, HeartPulse, Languages, LogOut, MoreHorizontal, RotateCcw, Search,
  Settings, UserRound, X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { OneMedLogo } from './OneMedLogo';
import { API_MODE, listNotifications, SESSION_EXPIRED_EVENT } from '../api/client';
import { nameForLocale } from '../../../shared/person-names.js';
import { setLang } from '../i18n';
import { resetDB } from '../data/demo';
import {
  compactLabelFor, groupedNavItems, navByRole, navItemsFor, notificationsPath, primaryNavItems, roleHome,
  roleLabelKey, sectionForPath, settingsPath,
} from './nav';
import { BackButton, Kbd, MenuDialog, Modal, useToast } from './ui';
import { CommandPalette } from './CommandPalette';
import { clearRosterSearch, discardUnrelatedRosterSearch, doctorRosterPath, queueRosterSearch } from './roster-search-intent';
import type { Role } from '../types';

type Suggestion = { to: string; label: string; icon: React.ReactNode; rosterSearch?: boolean };

export function AppShell({children}:{children:React.ReactNode}) {
  const { session, logout } = useAuth();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const [moreOpen,setMoreOpen] = useState(false);
  const [accountOpen,setAccountOpen] = useState(false);
  const [paletteOpen,setPaletteOpen] = useState(false);
  const [resetOpen,setResetOpen] = useState(false);
  const [searchOpen,setSearchOpen] = useState(false);
  const [activeSuggestion,setActiveSuggestion] = useState(-1);
  const [q,setQ] = useState('');
  const [unread,setUnread] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const roleKey = session?.user.role;
  const actorId = session?.user.uid;

  useEffect(()=>{
    discardUnrelatedRosterSearch(roleKey==='doctor'?actorId:undefined,location);
    setQ(''); setSearchOpen(false); setActiveSuggestion(-1); setPaletteOpen(false);
  },[actorId,roleKey,location.key,location.pathname]);

  useEffect(()=>{
    window.addEventListener(SESSION_EXPIRED_EVENT,clearRosterSearch);
    return ()=>window.removeEventListener(SESSION_EXPIRED_EVENT,clearRosterSearch);
  },[]);

  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='k'){ e.preventDefault(); setPaletteOpen(true); return; }
      if(e.key==='/' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)
        && !(e.target instanceof HTMLSelectElement) && !(e.target instanceof HTMLElement && e.target.isContentEditable)){
        e.preventDefault();
        if (searchRef.current?.getClientRects().length) searchRef.current.focus();
        else setPaletteOpen(true);
      }
      if(e.key==='Escape'){ setPaletteOpen(false); setSearchOpen(false); setMoreOpen(false); setAccountOpen(false); }
    };
    document.addEventListener('keydown',onKey);
    return ()=>document.removeEventListener('keydown',onKey);
  },[]);

  // Real unread count; refreshed whenever the route changes (e.g. after "mark all read").
  useEffect(()=>{
    if(!roleKey) return;
    let alive = true;
    void listNotifications()
      .then(list=>{ if(alive) setUnread(list.filter((n:{read?:boolean})=>!n.read).length); })
      .catch(()=>{ if(alive) setUnread(0); });
    return ()=>{ alive = false; };
  },[roleKey,location.pathname]);

  useEffect(()=>{
    if(!searchOpen) return;
    const onDown=(e:PointerEvent)=>{
      if(searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) setSearchOpen(false);
    };
    document.addEventListener('pointerdown',onDown);
    return ()=>document.removeEventListener('pointerdown',onDown);
  },[searchOpen]);

  useEffect(()=>{
    if (!searchOpen || activeSuggestion < 0) return;
    document.getElementById(`shell-result-${activeSuggestion}`)?.scrollIntoView?.({block:'nearest'});
  },[searchOpen,activeSuggestion]);

  if (!session) return <>{children}</>;
  const role: Role = session.user.role;
  const items = navByRole[role] || [];
  const allNav = navItemsFor(role);
  const groups = groupedNavItems(items);
  const { titleKey, backTo } = sectionForPath(role, location.pathname);
  // The shell always links to private controls, never a one-time bearer link.
  const emergencyHref = role === 'patient' ? '/app/patient/emergency' : null;
  const displayName = nameForLocale(session.user, i18n.language);
  const initials = displayName.slice(0,2).toUpperCase();
  const bellLabel = unread ? t('notificationsUnreadCount', { count: unread }) : t('notifications');

  const adminShell = role === 'admin' || role === 'hospital_admin';
  const recordSearch = role === 'patient' || role === 'doctor';
  const showInlineSearch = recordSearch || adminShell;
  const needle = q.trim().toLowerCase();
  const suggestions: Suggestion[] = [
    ...allNav.filter(i=>!needle || t(i.label).toLowerCase().includes(needle) || i.to.toLowerCase().includes(needle)).slice(0,8),
    ...(needle && role==='doctor' ? [{ to:doctorRosterPath, label:'searchPatientRoster', rosterSearch:true, icon:<Search className="ico" aria-hidden="true"/> }] : []),
  ];

  const nextLanguageCode = i18n.language === 'en' ? 'ع' : 'EN';
  const nextLanguage = i18n.language === 'en' ? t('arabic') : t('english');
  const toggleLang = () => setLang(i18n.language === 'en' ? 'ar' : 'en');
  const doLogout = async () => { clearRosterSearch(); await logout(); navigate('/login'); };
  const clearSearch = () => { setQ(''); setSearchOpen(false); setActiveSuggestion(-1); searchRef.current?.focus(); };
  const goTo = (to:string, rosterQuery?:string) => {
    if (role==='doctor' && to===doctorRosterPath && rosterQuery) queueRosterSearch(session.user.uid,location,rosterQuery);
    else clearRosterSearch();
    setQ(''); setSearchOpen(false); setActiveSuggestion(-1); navigate(to);
  };
  const navClass = (to:string, base='nav-link') => ({isActive}:{isActive:boolean}) =>
    `${base} ${isActive || (to !== roleHome[role] && location.pathname.startsWith(`${to}/`)) ? 'active' : ''}`;

  return <div className="app-shell">
    <a className="skip-link" href="#main-content">{t('skipToContent')}</a>

    <aside className="rail">
      <NavLink to={roleHome[role]} className="rail-brand" aria-label={t('appName')} title={t('appName')}>
        <span className="brand-mark" aria-hidden="true"><OneMedLogo compact decorative/></span>
        <span className="rail-label" aria-hidden="true" data-nav-label="">{t('appName')}</span>
      </NavLink>
      <nav className="rail-nav" aria-label={t('primaryNavigation')}>
        {groups.map((group,idx)=><div className="rail-group" key={`${group.key}-${idx}`}
          role="group" aria-label={group.key ? t(group.key) : undefined}>
          {idx > 0 && <span className="rail-divider" aria-hidden="true"/>}
          {group.key && <span className="rail-group-label" aria-hidden="true">{t(group.key)}</span>}
          {group.items.map(i=><NavLink key={i.to} to={i.to} end className={navClass(i.to,'rail-link')}
            aria-label={t(i.label)} title={t(i.label)}>
            <span className="rail-tip" aria-hidden="true">{t(i.label)}</span>
            <span className="nav-glyph" aria-hidden="true">{i.icon}</span><span className="rail-label" aria-hidden="true" data-nav-label="">{t(i.label)}</span>
          </NavLink>)}
        </div>)}
      </nav>
      <div className="rail-foot">
        <button type="button" className="rail-link" onClick={toggleLang} aria-label={t('language')}
          title={`${t('language')} · ${i18n.language==='en'?t('arabic'):t('english')}`}>
          <span className="rail-tip" aria-hidden="true">{t('language')}</span>
          <Languages className="ico" aria-hidden="true"/><span className="rail-label" aria-hidden="true" data-nav-label="">{t('language')}</span>
        </button>
        <button type="button" className="rail-link" onClick={()=>void doLogout()} aria-label={t('logout')} title={t('logout')}>
          <span className="rail-tip" aria-hidden="true">{t('logout')}</span>
          <LogOut className="ico" aria-hidden="true"/><span className="rail-label" aria-hidden="true" data-nav-label="">{t('logout')}</span>
        </button>
      </div>
    </aside>

    <div className="main-area">
      <header className="topbar">
        {backTo && <BackButton to={backTo} fallback={roleHome[role]}/>}
        <span className="topbar-title">{t(titleKey)}</span>

        {showInlineSearch && <div className="searchbox" ref={searchBoxRef} role="search">
          <Search size={16} className="search-icon" aria-hidden="true"/>
          <input ref={searchRef} className="input" type="text" enterKeyHint="search" dir="auto" placeholder={t('searchScreens')}
            role="combobox" value={q} aria-label={t('search')} aria-expanded={searchOpen} aria-controls="shell-search-results"
            aria-autocomplete="list" aria-activedescendant={searchOpen && suggestions[activeSuggestion] ? `shell-result-${activeSuggestion}` : undefined}
            onFocus={()=>{ setSearchOpen(true); setActiveSuggestion(-1); }}
            onBlur={e=>{ if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) setSearchOpen(false); }}
            onChange={e=>{ setQ(e.target.value); setSearchOpen(true); setActiveSuggestion(-1); }}
            onKeyDown={e=>{
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setSearchOpen(true);
                setActiveSuggestion(i=>Math.max(0, Math.min(suggestions.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
              } else if (e.key === 'Enter' && searchOpen && !e.nativeEvent.isComposing) {
                e.preventDefault();
                const selected = suggestions[Math.max(0,activeSuggestion)];
                if (selected) goTo(selected.to,selected.rosterSearch?q:undefined);
              } else if (e.key === 'Escape') { setSearchOpen(false); setActiveSuggestion(-1); }
            }}/>
          {q ? <button type="button" className="icon-btn search-clear" aria-label={t('clearSearch')} onClick={clearSearch}>
            <X size={14} aria-hidden="true"/>
          </button> : <Kbd>/</Kbd>}
          <div className="search-results" id="shell-search-results" role="listbox" aria-label={t('searchResults')} hidden={!searchOpen || !suggestions.length}>
            {suggestions.map((item,idx)=><div key={`${item.to}-${idx}`} id={`shell-result-${idx}`}
              className="search-result" role="option" aria-selected={activeSuggestion === idx} onMouseDown={e=>e.preventDefault()} onClick={()=>goTo(item.to,item.rosterSearch?q:undefined)}>
              <span className="nav-glyph" aria-hidden="true">{item.icon}</span><span>{t(item.label)}</span>
            </div>)}
          </div>
          {searchOpen && !suggestions.length && <p className="search-results search-no-results" role="status">{t('noSearchResults')}</p>}
        </div>}

        <div className="topbar-actions">
          <button type="button" className={`icon-btn shell-search-trigger${showInlineSearch?' compact-only':''}`}
            aria-haspopup="dialog" aria-expanded={paletteOpen} aria-label={t('search')} title={t('search')} onClick={()=>setPaletteOpen(true)}>
            <Search size={17} aria-hidden="true"/>
          </button>
          {emergencyHref && <NavLink to={emergencyHref} className="btn emergency-btn" aria-label={t('emergencyInfo')}>
            <HeartPulse size={17} aria-hidden="true"/><span className="emergency-label">{t('emergencyInfo')}</span>
          </NavLink>}
          <button type="button" className="icon-btn lang-btn" onClick={toggleLang}
            aria-label={`${t('language')} · ${nextLanguage} (${nextLanguageCode})`}
            title={`${t('language')} · ${nextLanguage}`}>
            <Languages size={17} aria-hidden="true"/>
            <span className="lang-code" aria-hidden="true">{nextLanguageCode}</span>
          </button>
          {API_MODE==='demo' && <button type="button" className="demo-flag" onClick={()=>setResetOpen(true)} aria-label={t('resetDemo')} title={t('resetDemo')}>
            <RotateCcw size={13} aria-hidden="true"/><span className="demo-label">{t('demoMode')}</span>
          </button>}
          <NavLink to={notificationsPath(role)} className="icon-btn bell-btn" aria-label={bellLabel} title={bellLabel}>
            <Bell size={17} aria-hidden="true"/>
            {unread > 0 && <span className="notif-count" aria-hidden="true">{unread>9?'9+':unread}</span>}
          </NavLink>
          <button type="button" className="avatar-btn" aria-haspopup="dialog" aria-expanded={accountOpen}
            aria-label={`${displayName} · ${t('accountMenu')}`} onClick={()=>setAccountOpen(true)}>
            <span className="avatar" aria-hidden="true"><UserRound size={17}/></span>
            <bdi className="account-name">{displayName}</bdi>
            <ChevronDown size={14} aria-hidden="true"/>
          </button>
        </div>
      </header>

      <main className="page-content" id="main-content" tabIndex={-1}><SignInPinRecommendation settingsTo={settingsPath(role)}/>{children}</main>
    </div>

    <nav className="tabbar" aria-label={t('primaryNavigation')}>
      {primaryNavItems(role).map(item=>{
        const full = t(item.label);
        const display = t(compactLabelFor(item.label));
        const name = ` ${full.toLocaleLowerCase()} `.includes(` ${display.toLocaleLowerCase()} `) ? full : `${display} (${full})`;
        return <NavLink key={item.to} to={item.to} end className={navClass(item.to,'tabbar-link')} aria-label={name}>
          <span className="nav-glyph" aria-hidden="true">{item.icon}</span>
          <span className="tabbar-label" aria-hidden="true" data-nav-label="">{display}</span>
        </NavLink>;
      })}
      <button type="button" className="tabbar-link" aria-haspopup="dialog" aria-expanded={moreOpen} aria-label={t('more')}
        onClick={()=>setMoreOpen(true)}>
        <MoreHorizontal className="ico" aria-hidden="true"/><span className="tabbar-label" aria-hidden="true" data-nav-label="">{t('more')}</span>
      </button>
    </nav>

    {moreOpen && <MenuDialog label={t('more')} className="sheet-dialog" onClose={()=>setMoreOpen(false)}>
      <nav className="sheet-nav" aria-label={t('primaryNavigation')}>
        {allNav.map(i=><NavLink key={i.to} to={i.to} className="menu-link" onClick={()=>setMoreOpen(false)}>
          <span className="nav-glyph" aria-hidden="true">{i.icon}</span><span>{t(i.label)}</span>
        </NavLink>)}
      </nav>
      <div className="sheet-foot">
        <button type="button" className="menu-link" onClick={toggleLang}><Languages size={16} aria-hidden="true"/>
          <span>{t('language')}</span><span className="menu-value">{i18n.language==='en'?t('arabic'):t('english')}</span>
        </button>
        <button type="button" className="menu-link danger" onClick={()=>{setMoreOpen(false);void doLogout();}}>
          <LogOut size={16} aria-hidden="true"/><span>{t('logout')}</span>
        </button>
      </div>
    </MenuDialog>}

    {accountOpen && <MenuDialog label={displayName} className="account-dialog" onClose={()=>setAccountOpen(false)}>
      <div className="account-summary">
        <span className="avatar" aria-hidden="true">{initials}</span>
        <div><strong dir="auto">{displayName}</strong><small>{t(roleLabelKey(role))}</small>{session.user.workTitle && <small dir="auto">{session.user.workTitle}</small>}</div>
      </div>
      <NavLink to={settingsPath(role)} className="menu-link" onClick={()=>setAccountOpen(false)}>
        <Settings size={16} aria-hidden="true"/><span>{t('settings')}</span>
      </NavLink>
      <button type="button" className="menu-link" onClick={toggleLang}><Languages size={16} aria-hidden="true"/>
        <span>{t('language')}</span><span className="menu-value">{i18n.language==='en'?t('arabic'):t('english')}</span>
      </button>
      <button type="button" className="menu-link danger" onClick={()=>{setAccountOpen(false);void doLogout();}}>
        <LogOut size={16} aria-hidden="true"/><span>{t('logout')}</span>
      </button>
    </MenuDialog>}

    {paletteOpen && <CommandPalette role={role} onNavigate={goTo} onClose={()=>setPaletteOpen(false)}/>}
    {resetOpen && <Modal title={t('resetDemo')} onClose={()=>setResetOpen(false)} footer={<>
      <button type="button" className="btn outline" onClick={()=>setResetOpen(false)}>{t('cancel')}</button>
      <button type="button" className="btn danger" onClick={()=>{resetDB();toast(t('demoReset'));setTimeout(()=>window.location.reload(),250);}}>{t('resetDemo')}</button>
    </>}><p>{t('resetDemoHint')}</p></Modal>}
  </div>;
}
