import { useEffect, type RefObject } from 'react';

export const KEYBOARD_FRAME_MEDIA = '(max-width: 820px), (max-width: 950px) and (max-height: 500px) and (orientation: landscape)';
type Viewport = Pick<VisualViewport, 'height' | 'offsetTop' | 'scale'>;
const EDITABLE = 'textarea:not([readonly], [disabled]), input:is(:not([type]),[type=text],[type=search],[type=email],[type=tel],[type=url],[type=number],[type=password]):not([readonly], [disabled]), [contenteditable=true]';

export function keyboardViewport(layoutHeight: number, view: Viewport, editing: boolean, previouslyFitted = false) {
  const { height, offsetTop, scale } = view;
  // Small differences come from browser chrome. Pinch zoom belongs to the browser, not the keyboard layout.
  if (!(editing || previouslyFitted) || ![layoutHeight, height, offsetTop, scale].every(Number.isFinite)
    || height < 1 || Math.abs(scale - 1) > .02 || layoutHeight - height < 96) return;
  return {
    height: Math.floor(height),
    top: Math.round(Math.max(0, Math.min(offsetTop, layoutHeight - height))),
  };
}

/** Constrain only a mobile frame containing a focused editable field, without disabling native zoom. */
export function useKeyboardViewport<T extends HTMLElement>(target: RefObject<T>, onFit?: () => void) {
  useEffect(() => {
    const node = target.current;
    const viewport = window.visualViewport;
    const media = window.matchMedia?.(KEYBOARD_FRAME_MEDIA);
    if (!node || !viewport || !media) return;
    let frame: number | undefined;
    let previous: ReturnType<typeof keyboardViewport>;
    const clear = () => {
      node.style.removeProperty('--keyboard-height');
      node.style.removeProperty('--keyboard-top');
    };
    const measure = () => {
      frame = undefined;
      const active = node.ownerDocument.activeElement;
      const editing = Boolean(active && node.contains(active) && active.matches(EDITABLE));
      const next = media.matches ? keyboardViewport(window.innerHeight, viewport, editing, Boolean(previous)) : undefined;
      if (next?.height === previous?.height && next?.top === previous?.top) return;
      previous = next;
      if (next) {
        node.style.setProperty('--keyboard-height', next.height + 'px');
        node.style.setProperty('--keyboard-top', next.top + 'px');
      } else clear();
      onFit?.();
    };
    const schedule = () => { if (frame === undefined) frame = window.requestAnimationFrame(measure); };
    viewport.addEventListener('resize', schedule);
    viewport.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    media.addEventListener('change', schedule);
    node.addEventListener('focusin', schedule);
    node.addEventListener('focusout', schedule);
    schedule();
    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', schedule);
      viewport.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      media.removeEventListener('change', schedule);
      node.removeEventListener('focusin', schedule);
      node.removeEventListener('focusout', schedule);
      clear();
    };
  }, [target, onFit]);
}
