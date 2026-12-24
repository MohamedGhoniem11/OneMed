import { useEffect, useRef, useState } from 'react';
import type { EmergencyPrivacyChoices, EmergencyPrivacySnapshot } from '../../api/client';
import { updateEmergencyPrivacy } from '../../api/client';

export const privacyKeys = [
  'showFullName', 'showInitials', 'showBloodType', 'showAllergies', 'showConditions',
  'showMedications', 'showContacts', 'showPhysician', 'aiChatbotEnabled',
] as const satisfies readonly (keyof EmergencyPrivacyChoices)[];

export type StudioPrivacyRead = { projection: EmergencyPrivacySnapshot; startedAt: number };

export function useEmergencyPrivacy(initial: StudioPrivacyRead | null, online: boolean) {
  const [saved, setSaved] = useState<{ projection: EmergencyPrivacySnapshot; completedAt: number } | null>(null);
  const [changes, setChanges] = useState<Partial<EmergencyPrivacyChoices>>({});
  const [failed, setFailed] = useState(false);
  const [working, setWorking] = useState(false);
  const current = useRef<AbortController | null>(null);

  useEffect(() => () => { current.current?.abort(); current.current = null; }, []);

  const pending = Object.keys(changes).length > 0;
  useEffect(() => {
    if (!pending || !online || failed || working) return;
    const timer = window.setTimeout(() => {
      if (current.current) return;
      const controller = new AbortController();
      current.current = controller;
      setWorking(true);
      void updateEmergencyPrivacy(changes, controller.signal).then(result => {
        if (controller.signal.aborted) return;
        setSaved({ projection: result, completedAt: performance.now() });
        // Keep only the settings that changed again while the previous save was in flight.
        setChanges(previous => {
          const waiting: Partial<EmergencyPrivacyChoices> = {};
          for (const key of privacyKeys) {
            if (previous[key] !== undefined && previous[key] !== changes[key] && previous[key] !== result.settings[key]) waiting[key] = previous[key];
          }
          return waiting;
        });
      }).catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      }).finally(() => {
        if (current.current === controller) { current.current = null; setWorking(false); }
      });
    }, 160);
    return () => window.clearTimeout(timer);
  }, [changes, failed, online, pending, working]);

  return {
    privacy: initial && (!saved || initial.startedAt > saved.completedAt) ? initial.projection : saved?.projection ?? null,
    changes, pending, failed, saved: Boolean(saved),
    choose: (key: keyof EmergencyPrivacyChoices, enabled: boolean) => {
      setChanges(previous => ({ ...previous, [key]: enabled }));
    },
    chooseName: (choice: 'hidden' | 'initials' | 'full') => {
      setChanges(previous => ({ ...previous, showFullName: choice === 'full', showInitials: choice === 'initials' }));
    },
    retry: () => setFailed(false),
  };
}
