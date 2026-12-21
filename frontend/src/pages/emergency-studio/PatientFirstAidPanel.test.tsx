import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type PrivateFirstAidTopic } from '../../api/client';
import { setLang } from '../../i18n';
import { PatientFirstAidPanel } from './PatientFirstAidPanel';

const { fetchTips } = vi.hoisted(() => ({ fetchTips: vi.fn() }));
vi.mock('../../api/client', () => ({ loadPrivateFirstAid: fetchTips }));

const syntheticTopic: PrivateFirstAidTopic = {
  title: 'Synthetic preparedness reminder',
  text: 'Synthetic private result',
  reference: { label: 'Source', url: 'https://www.nhs.uk/conditions/asthma/' },
};

describe('private preparedness panel', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    fetchTips.mockReset();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => { setLang('en'); root.render(<PatientFirstAidPanel/>); });
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); setLang('en'); });
    host.remove();
    vi.unstubAllGlobals();
  });

  it('requires an explicit click, shows only transient results, and clears them when hidden', async () => {
    expect(fetchTips).not.toHaveBeenCalled();
    expect(host.textContent).toContain('In an emergency, call 123');
    const toggle = host.querySelector('button')!;
    toggle.focus();
    fetchTips.mockResolvedValue({ topics: [syntheticTopic] });
    await act(async () => toggle.click());
    expect(fetchTips).toHaveBeenCalledExactlyOnceWith('en', expect.any(AbortSignal));
    expect(document.activeElement).toBe(toggle);
    expect(host.textContent).toContain('Synthetic private result');
    expect(host.querySelector('a')?.rel).toContain('noreferrer');
    await act(async () => toggle.click());
    expect(host.textContent).not.toContain('Synthetic private result');
  });

  it('does not re-consent when switching to Egyptian Arabic and discards delayed results', async () => {
    let complete!: (reply: { topics: PrivateFirstAidTopic[] }) => void;
    fetchTips.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    await act(async () => host.querySelector('button')!.click());
    const signal = fetchTips.mock.calls[0][1] as AbortSignal;
    await act(async () => setLang('ar'));
    expect(signal.aborted).toBe(true);
    await act(async () => complete({ topics: [syntheticTopic] }));
    expect(fetchTips).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[lang="ar-EG"]')?.getAttribute('dir')).toBe('rtl');
    expect(host.textContent).not.toContain('Synthetic private result');
  });
});
