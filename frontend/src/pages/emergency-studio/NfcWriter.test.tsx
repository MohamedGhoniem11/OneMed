import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NfcWriter } from './NfcWriter';
import { tagMessage, type NfcTagMessage } from './nfc-device';

const fakes = vi.hoisted(() => ({ write: vi.fn(), lock: vi.fn(), supported: true }));
const origin = 'https://wearable-fixture.example';
const issued = origin + '/nfc/om_nfc_v3_' + 'A'.repeat(43);
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }) }));
vi.mock('./nfc-device', async (load) => {
  const actual = await load<typeof import('./nfc-device')>();
  class Reader {
    write(message: NfcTagMessage, options?: {overwrite?:boolean}) { return fakes.write(message, options); }
    makeReadOnly(options?: {signal?:AbortSignal}) { return fakes.lock(options); }
  }
  return {
    ...actual,
    nfcWriterConstructor: () => fakes.supported ? Reader : null,
    tagMessage: (url: string) => actual.tagMessage(url, 'https://wearable-fixture.example'),
  };
});

let host: HTMLDivElement;
let root: Root;
const button = (label: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === label);
async function click(label: string) {
  const control = button(label);
  expect(control, label).toBeDefined();
  await act(async()=>control!.click());
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  fakes.supported = true;
  fakes.write.mockReset().mockResolvedValue(undefined);
  fakes.lock.mockReset().mockResolvedValue(undefined);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async()=>root.unmount());
  host.remove(); vi.unstubAllGlobals();
});

describe('NFC studio browser controls', () => {
  it('builds exactly one URL record and rejects unrelated or nonsecure links', () => {
    expect(tagMessage(issued, origin)).toEqual({ records: [{ recordType: 'url', data: issued }] });
    expect(tagMessage(issued.replace('https:', 'http:'), origin)).toBeNull();
    expect(tagMessage(issued + '?fixture=value', origin)).toBeNull();
    expect(tagMessage(origin + '/dashboard', origin)).toBeNull();
  });

  it('never calls hardware until a click and locks only after written, checked, and separately confirmed', async () => {
    await act(async()=>root.render(<NfcWriter url={issued}/>));
    expect(fakes.write).not.toHaveBeenCalled();
    expect(fakes.lock).not.toHaveBeenCalled();
    await click('Write to a blank tag');
    expect(fakes.write).toHaveBeenCalledWith({ records:[{recordType:'url', data:issued}] },
      expect.objectContaining({ overwrite: false }));
    expect(button('Make tag permanently read-only')?.disabled).toBe(true);
    await act(async()=>host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await click('Make tag permanently read-only');
    expect(fakes.lock).not.toHaveBeenCalled();
    await click('Lock tag permanently');
    expect(fakes.lock).toHaveBeenCalledTimes(1);
  });

  it('shows QR fallback and never accesses hardware when writing is unavailable', async () => {
    fakes.supported = false;
    await act(async()=>root.render(<NfcWriter url={issued}/>));
    expect(host.textContent).toContain('Use the QR code or link instead');
    expect(button('Write to a blank tag')).toBeUndefined();
    expect(fakes.write).not.toHaveBeenCalled();
    expect(fakes.lock).not.toHaveBeenCalled();
  });
});
