const KEY = 'onemed:passkey-enrolled';

export function rememberPasskeyEnrollment() {
  try { sessionStorage.setItem(KEY, '1'); } catch { /* Router state remains available. */ }
}

export function hasPasskeyEnrollmentNotice(): boolean {
  try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function clearPasskeyEnrollmentNotice() {
  try { sessionStorage.removeItem(KEY); } catch { /* Storage may be unavailable. */ }
}
