import { useCallback, useEffect, useRef, useState } from 'react';
import { changeEmergencyLink, emergencySettings, revokeOwnEmergencyQr } from '../../api/client';
import type { EmergencyLinkReceipt, EmergencyStudioSnapshot } from '../../api/client';
import type { StudioPrivacyRead } from './useEmergencyPrivacy';

export type LinkAction = 'create' | 'rotate' | 'revoke' | 'revokeQr' | 'nfc';
type Status = Pick<EmergencyStudioSnapshot, 'activeCount' | 'tagCount' | 'expiresAt' | 'qr' | 'nfc'>;
type Slot = 'qr' | 'nfc';
type PublishedLink = Pick<EmergencyLinkReceipt, 'url' | 'createdAt' | 'expiresAt'>;
type Revealed = Partial<Record<Slot, PublishedLink>>;
const noLinks: Status = { activeCount: 0, tagCount: 0, expiresAt: null, qr: null, nfc: null };

function ownLink(link: PublishedLink | undefined, slot: Status[Slot] | undefined, now: number) {
  return link && link.createdAt === slot?.createdAt && link.expiresAt === slot?.expiresAt
    && Date.parse(link.expiresAt) > now ? link : undefined;
}

function checkLink(receipt: PublishedLink, slot: Status[Slot], kind: Slot): PublishedLink {
  const url = new URL(receipt.url);
  const secure = url.protocol === 'https:';
  const localQr = kind === 'qr' && url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  const path = kind === 'qr' ? /^\/emergency\/[A-Za-z0-9_-]+$/ : /^\/nfc\/[A-Za-z0-9_-]+$/;
  if ((!secure && !localQr) || url.username || url.password || url.search || url.hash || !path.test(url.pathname)
    || !ownLink(receipt, slot, Date.now())) throw new Error('No confirmed link receipt');
  return { url: url.href, createdAt: receipt.createdAt, expiresAt: receipt.expiresAt };
}

export function useEmergencyLinks() {
  const [status, setStatus] = useState<Status | null>(null);
  const [initialPrivacy, setInitialPrivacy] = useState<StudioPrivacyRead | null>(null);
  const [access, setAccess] = useState<EmergencyStudioSnapshot['access']>([]);
  const [accessUnavailable, setAccessUnavailable] = useState(false);
  const [known, setKnown] = useState<Revealed>({});
  const [operation, setOperation] = useState<LinkAction | 'reading' | null>('reading');
  const [fault, setFault] = useState(false);
  const [lastAction, setLastAction] = useState<LinkAction | null>(null);
  const [now, setNow] = useState(Date.now);
  const request = useRef<AbortController | null>(null);

  const release = useCallback((controller: AbortController) => {
    if (request.current === controller) {
      request.current = null;
      setOperation(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setOperation('reading');
    const startedAt = performance.now();
    try {
      const fresh = await emergencySettings(controller.signal);
      if (controller.signal.aborted) return;
      const time = Date.now();
      const { activeCount, tagCount, expiresAt, qr, nfc, access, visible, settings, language, emergencyNumber } = fresh;
      setNow(time);
      setStatus({ activeCount, tagCount, expiresAt, qr, nfc });
      setAccess(access);
      setAccessUnavailable(fresh.accessUnavailable === true);
      setInitialPrivacy({ projection: { visible, settings, language, emergencyNumber }, startedAt });
      let opened: PublishedLink | undefined;
      if (qr && fresh.qrUrl) {
        try { opened = checkLink({ ...qr, url: fresh.qrUrl }, qr, 'qr'); }
        catch { /* Invalid/expired recovery must never invalidate the controls. */ }
      }
      setKnown(previous => ({ qr: opened ?? ownLink(previous.qr, qr, time), nfc: ownLink(previous.nfc, nfc, time) }));
      setFault(false);
    } catch {
      if (!controller.signal.aborted) setFault(true);
    } finally { release(controller); }
  }, [release]);

  useEffect(() => {
    void refresh();
    return () => { request.current?.abort(); request.current = null; };
  }, [refresh]);

  async function change(action: LinkAction) {
    if (request.current || fault || !status || !navigator.onLine) return;
    const controller = new AbortController();
    request.current = controller;
    setOperation(action);
    setLastAction(null);
    if (action === 'rotate' || action === 'revoke') setKnown({});
    if (action === 'nfc') setKnown(previous => ({ qr: previous.qr }));
    if (action === 'revokeQr') setKnown(previous => ({ nfc: previous.nfc }));
    try {
      if (action === 'revoke') {
        await changeEmergencyLink('revoke', controller.signal);
        if (controller.signal.aborted) return;
        setStatus(noLinks);
      } else if (action === 'revokeQr') {
        if (!status.qr?.id) return;
        const fresh = await revokeOwnEmergencyQr(status.qr.id, controller.signal);
        if (controller.signal.aborted) return;
        setStatus(fresh);
        setKnown(previous => ({ nfc: ownLink(previous.nfc, fresh.nfc, Date.now()) }));
      } else {
        const receipt = await changeEmergencyLink(action, controller.signal);
        if (controller.signal.aborted) return;
        const kind = action === 'nfc' ? 'nfc' : 'qr';
        const link = checkLink(receipt, receipt.status[kind], kind);
        setStatus(receipt.status);
        setKnown(previous => ({
          qr: kind === 'qr' ? link : ownLink(previous.qr, receipt.status.qr, Date.now()),
          nfc: kind === 'nfc' ? link : ownLink(previous.nfc, receipt.status.nfc, Date.now()),
        }));
      }
      setNow(Date.now());
      setLastAction(action);
    } catch {
      // The server may have acted before the connection failed. Require a status check, never automatically reissue.
      if (!controller.signal.aborted) setFault(true);
    } finally { release(controller); }
  }

  const qr = status?.qr && Date.parse(status.qr.expiresAt) > now ? status.qr : null;
  const nfc = status?.nfc && Date.parse(status.nfc.expiresAt) > now ? status.nfc : null;
  useEffect(() => {
    const tick = () => {
      const time = Date.now();
      setNow(time);
      setKnown(previous => ({
        qr: ownLink(previous.qr, status?.qr, time),
        nfc: ownLink(previous.nfc, status?.nfc, time),
      }));
    };
    const due = Math.min(qr ? Date.parse(qr.expiresAt) : Infinity, nfc ? Date.parse(nfc.expiresAt) : Infinity);
    const timer = Number.isFinite(due) ? window.setTimeout(tick, Math.min(43_200_000, Math.max(0, due - now))) : null;
    window.addEventListener('focus', tick);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('focus', tick);
    };
  }, [qr, nfc, now, status]);

  return { status, initialPrivacy, access, accessUnavailable, refresh, change, fault, operation, lastAction, qr, nfc,
    count: Number(Boolean(qr)) + Number(Boolean(nfc)),
    qrUrl: !fault ? ownLink(known.qr, qr, now)?.url ?? null : null,
    nfcUrl: !fault ? ownLink(known.nfc, nfc, now)?.url ?? null : null,
  };
}
