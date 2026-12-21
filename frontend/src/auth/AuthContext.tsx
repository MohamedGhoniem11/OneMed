import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { Session } from '../types';
import * as api from '../api/client';

interface AuthCtx {
  session: Session | null;
  expired: boolean;
  login: (email:string, password:string) => Promise<api.LoginResult>;
  register: (data:api.RegisterPayload) => Promise<api.RegistrationResult>;
  verifyOtp: (challengeId:string, code:string) => Promise<void>;
  verifyMfa: (token:string, code:string) => Promise<void>;
  verifyLoginPin: (token:string, pin:string) => Promise<api.LoginResult>;
  verifyStaffPasskey: (challenge: Extract<api.LoginResult, {kind:'passkey'}>) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u:any) => void;
}
const Ctx = createContext<AuthCtx | null>(null);
const timedOut = (session: Session | null) => session !== null && !(Date.parse(session.expiresAt) > Date.now());

export function AuthProvider({children}:{children:React.ReactNode}) {
  // Initialization is pure even when React intentionally calls it twice.
  const [initial] = useState(() => {
    const stored = api.getSession();
    const expired = timedOut(stored);
    return { session: expired ? null : stored, expired };
  });
  const [session, setSession] = useState(initial.session);
  const [expired, setExpired] = useState(initial.expired);
  useEffect(() => {
    const expire = (event?: Event) => {
      if (api.getSession()) return;
      setSession(null);
      const intentional = event instanceof CustomEvent && event.detail === api.PASSWORD_CHANGED_SESSION_END;
      setExpired(!intentional);
    };
    const sync = () => {
      const stored = api.getSession();
      if (timedOut(stored)) {
        api.saveSession(null);
        expire();
      } else {
        if (stored) setExpired(false);
        setSession(current => stored?.token === current?.token ? current : stored);
      }
    };
    sync();
    const timer = setInterval(sync, 30000);
    window.addEventListener(api.SESSION_EXPIRED_EVENT, expire);
    return () => {
      clearInterval(timer);
      window.removeEventListener(api.SESSION_EXPIRED_EVENT, expire);
    };
  }, []);
  const login = useCallback(async (email:string, password:string) => {
    const result = await api.login(email, password);
    if (result.kind === 'session') { setExpired(false); setSession(result.session); }
    return result;
  }, []);
  const verifyLoginPin = useCallback(async (token:string, pin:string) => {
    const result = await api.verifyLoginPin(token, pin);
    if (result.kind === 'session') { setExpired(false); setSession(result.session); }
    return result;
  }, []);
  const verifyMfa = useCallback(async (t:string,code:string) => {
    setSession(await api.verifyMfa(t,code));
    setExpired(false);
  }, []);
  const verifyStaffPasskey = useCallback(async (challenge: Extract<api.LoginResult, {kind:'passkey'}>) => {
    const { startAuthentication } = await import('@simplewebauthn/browser');
    const response = await startAuthentication({ optionsJSON: challenge.options });
    setSession(await api.verifyStaffPasskey(challenge.token, response));
    setExpired(false);
  }, []);
  const logout = useCallback(async () => { await api.logout(); setSession(null); setExpired(false); }, []);
  const setUser = useCallback((u:any) => {
    setSession(previous => {
      const stored = api.getSession();
      if (!stored || stored.user.uid !== previous?.user.uid || u?.uid !== stored.user.uid) return previous;
      const next = {...stored, user:u};
      api.saveSession(next);
      return next;
    });
  }, []);
  return <Ctx.Provider value={{session,expired,login,register:api.register,verifyOtp:api.verifyOtp,verifyMfa,verifyLoginPin,verifyStaffPasskey,logout,setUser}}>{children}</Ctx.Provider>;
}
export function useAuth() { const c = useContext(Ctx); if(!c) throw new Error('useAuth outside provider'); return c; }
