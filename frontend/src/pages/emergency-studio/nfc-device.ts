export interface NfcTagMessage { records: [{ recordType: 'url'; data: string }] }
export interface NfcWriterDevice {
  write(message: NfcTagMessage, options?: { overwrite?: boolean; signal?: AbortSignal }): Promise<void>;
  makeReadOnly?(options?: { signal?: AbortSignal }): Promise<void>;
}
type NfcConstructor = { new(): NfcWriterDevice; prototype: NfcWriterDevice };

export function nfcWriterConstructor(): NfcConstructor | null {
  if (typeof window === 'undefined' || !window.isSecureContext || window.location.protocol !== 'https:' || window.top !== window.self) return null;
  const reader = (window as typeof window & { NDEFReader?: NfcConstructor }).NDEFReader;
  return typeof reader === 'function' && typeof reader.prototype?.write === 'function' ? reader : null;
}

export function canWriteNfc(): boolean { return Boolean(nfcWriterConstructor()); }

/** Write only the server-issued, same-site HTTPS NFC capability, never patient data. */
export function tagMessage(raw: string, currentOrigin: string): NfcTagMessage | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.origin !== currentOrigin || url.username || url.password
        || url.search || url.hash || !/^\/nfc\/om_nfc_v3_[A-Za-z0-9_-]{43}$/.test(url.pathname)) return null;
    return { records: [{ recordType: 'url', data: url.href }] };
  } catch {
    return null;
  }
}
