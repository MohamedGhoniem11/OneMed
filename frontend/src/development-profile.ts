export type DevelopmentProfile = 'main' | 'demo' | 'fallback' | null;

// Fixed at startup, never inferred from a failed request or a browser setting.
export function developmentProfile(dev: boolean, flag?: string): DevelopmentProfile {
  return dev && (flag === 'main' || flag === 'demo' || flag === 'fallback') ? flag : null;
}
// Unlike a VITE_* variable, this constant exists only in the owned launcher.
// A stray frontend .env must never label an ordinary connected API as demo.
declare const __ONEMED_DEV_PROFILE__: string | undefined;
export const currentDevelopmentProfile = developmentProfile(import.meta.env.DEV,
  typeof __ONEMED_DEV_PROFILE__ === 'undefined' ? undefined : __ONEMED_DEV_PROFILE__);
export function developmentSessionKey(profile: DevelopmentProfile) {
  if (profile === 'main') return 'onemed.dev-main.session';
  if (profile === 'demo' || profile === 'fallback') return 'onemed.showcase-v4.session';
  return 'onemed.session';
}

