import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { keyboardViewport, useKeyboardViewport } from './useKeyboardViewport';

describe('mobile keyboard geometry', () => {
  it('fits the panned keyboard viewport only at normal zoom with an editable target', () => {
    const view = { height: 425, offsetTop: 30, scale: 1 };
    expect(keyboardViewport(844, view, true)).toEqual({ height: 425, top: 30 });
    expect(keyboardViewport(844, view, false)).toBeUndefined();
    expect(keyboardViewport(844, view, false, true)).toEqual({ height: 425, top: 30 });
    expect(keyboardViewport(844, { ...view, scale: 1.5 }, true)).toBeUndefined();
    expect(keyboardViewport(844, { ...view, height: 802 }, true)).toBeUndefined();
  });

  it('caps offset within the layout and supports compact landscape', () => {
    const view = { height: 180.8, offsetTop: 230.1, scale: 1 };
    expect(keyboardViewport(390, view, true)).toEqual({ height: 180, top: 209 });
    expect(keyboardViewport(390, { ...view, offsetTop: -5 }, true)).toEqual({ height: 180, top: 0 });
    expect(keyboardViewport(390, { ...view, height: NaN }, true)).toBeUndefined();
  });

  it('scopes and coalesces live geometry, resets on close and removes listeners on unmount', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const root = createRoot(mount);
    const viewport = Object.assign(new EventTarget(), { height: 500, offsetTop: 24, scale: 1 });
    const media = Object.assign(new EventTarget(), { matches: true });
    const fit = vi.fn();
    let nextFrame: FrameRequestCallback | undefined;
    const request = vi.fn((callback: FrameRequestCallback) => { nextFrame = callback; return 1; });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('visualViewport', viewport);
    vi.stubGlobal('innerHeight', 844);
    vi.stubGlobal('matchMedia', () => media);
    vi.stubGlobal('requestAnimationFrame', request);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const flush = () => { const callback = nextFrame; nextFrame = undefined; callback?.(100); };
    function Probe() {
      const ref = useRef<HTMLElement>(null);
      useKeyboardViewport(ref, fit);
      return <section ref={ref}><textarea aria-label="Fixture composer"/></section>;
    }
    try {
      await act(async () => root.render(<Probe/>));
      const section = mount.querySelector('section')!;
      const editor = section.querySelector('textarea')!;
      flush();
      expect(section.style.getPropertyValue('--keyboard-height')).toBe('');
      editor.focus();
      viewport.dispatchEvent(new Event('scroll'));
      viewport.dispatchEvent(new Event('resize'));
      expect(request).toHaveBeenCalledTimes(2); // initial and the batch of three events
      flush();
      expect(section.style.getPropertyValue('--keyboard-height')).toBe('500px');
      expect(section.style.getPropertyValue('--keyboard-top')).toBe('24px');
      editor.blur();
      viewport.height = 844;
      viewport.offsetTop = 0;
      viewport.dispatchEvent(new Event('resize'));
      flush();
      expect(fit).toHaveBeenCalledTimes(2);
      expect(section.style.getPropertyValue('--keyboard-height')).toBe('');
      await act(async () => root.render(null));
      viewport.dispatchEvent(new Event('scroll'));
      expect(nextFrame).toBeUndefined();
    } finally {
      await act(async () => root.unmount());
      mount.remove();
      vi.unstubAllGlobals();
    }
  });
});
