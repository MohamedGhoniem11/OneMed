import { useSyncExternalStore } from 'react';
import { Field } from '../../components/ui';

const query = '(max-width: 760px), (any-pointer: coarse)';
const media = () => typeof window !== 'undefined' ? window.matchMedia?.(query) : undefined;
const isCompact = () => media()?.matches ?? false;
function subscribe(notify: () => void) {
  const current = media();
  if (!current) return () => {};
  if (typeof current.addEventListener === 'function') {
    current.addEventListener('change', notify);
    return () => current.removeEventListener('change', notify);
  }
  current.addListener?.(notify);
  return () => current.removeListener?.(notify);
}

/** Small chart marks remain visual on touch devices; a native field selects the exact same observations. */
export function usePlotPicker() {
  return useSyncExternalStore(subscribe, isCompact, () => false);
}

export function PlotPicker({ label, entries, value, onChange }: {
  label: string; entries: ReadonlyArray<{ id: string; label: string }>; value: string; onChange: (id: string) => void;
}) {
  return <Field label={label}>
    <select className="input" dir="auto" value={value} onChange={event => onChange(event.target.value)}>
      {entries.map(entry => <option key={entry.id} value={entry.id} dir="auto">{entry.label}</option>)}
    </select>
  </Field>;
}
