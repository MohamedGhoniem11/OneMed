import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { setLang } from '../i18n';
import { DevelopmentNotice } from './DevelopmentNotice';
import { developmentProfile, developmentSessionKey } from '../development-profile';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); localStorage.clear(); setLang('en'); });
describe('development mode separation', () => {
  it('distinguishes deliberate demo from setup fallback in English and Arabic, and never labels main as demo', () => {
    setLang('en');
    const fallback=renderToStaticMarkup(<DevelopmentNotice profile="fallback"/>);
    expect(fallback).toContain('Synthetic data only');
    expect(fallback).toContain('Main setup is missing or invalid');
    expect(renderToStaticMarkup(<DevelopmentNotice profile="demo"/>)).not.toContain('Main setup is missing');
    expect(renderToStaticMarkup(<DevelopmentNotice profile="main"/>)).toBe('');
    expect(renderToStaticMarkup(<DevelopmentNotice profile={null}/>)).toBe('');
    setLang('ar');
    expect(renderToStaticMarkup(<DevelopmentNotice profile="fallback"/>)).toContain('بيانات وهمية فقط');
  });
  it('does not accept a production/client setting as a demo or reuse an old session namespace', () => {
    expect(developmentProfile(false,'fallback')).toBeNull();
    expect(developmentProfile(true,'unexpected')).toBeNull();
    expect(developmentSessionKey('main')).not.toBe(developmentSessionKey(null));
    expect(developmentSessionKey('main')).not.toBe(developmentSessionKey('demo'));
    expect(developmentSessionKey('fallback')).toBe(developmentSessionKey('demo'));
  });
  it('ignores untrusted VITE_* demo labels on an independently started frontend', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_ONEMED_PROFILE','fallback');
    expect((await import('../development-profile')).currentDevelopmentProfile).toBeNull();
  });
  it.each(['main','demo','fallback'])('keeps %s on its API, including after an outage', async profile => {
    vi.resetModules(); vi.stubGlobal('__ONEMED_DEV_PROFILE__',profile); vi.stubEnv('VITE_API_MODE','demo');
    vi.stubGlobal('fetch',vi.fn().mockRejectedValue(Error('simulated unavailable provider')));
    localStorage.setItem('onemed.session',JSON.stringify({token:'old-synthetic-session'}));
    const api=await import('../api/client');
    expect(api.API_MODE).toBe('api'); expect(api.getSession()).toBeNull();
    await expect(api.login('fixture@example.invalid','fixture-only')).rejects.toThrow(/unavailable/);
    await expect(api.mutate(()=>true)).rejects.toThrow(/Browser fixtures are unavailable/);
    await expect(api.chatbot('fixture')).rejects.toThrow(/Browser fixtures are unavailable/);
    expect(Object.keys(localStorage)).not.toContain('onemed.demo.db');
    expect(api.getSession()).toBeNull();
  });
});
