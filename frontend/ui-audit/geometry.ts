import type { Page } from '@playwright/test';

/** Report only closed category names and sizes. Never emit visible text, selectors, URLs, ids or values. */
export function responsiveGeometry(page: Page) {
  return page.evaluate(() => {
    type Group = { count: number; under44: number; minWidth: number; minHeight: number };
    type FieldGroup = { count: number; below16: number; named: number; visibleLabel: number; inputModeDeclared: number; minFontPx: number };
    const targetGroups: Record<string, Group> = {};
    const inputs: Record<string, FieldGroup> = {};
    let disabled = 0;
    let background = 0;
    let hidden = 0;

    const dialog = document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]');
    const visibleRect = (node: Element): DOMRect | null => {
      if (node.closest('[hidden], [inert], [aria-hidden="true"]')) return null;
      const style = getComputedStyle(node);
      if (style.visibility !== 'visible' || style.display === 'none') return null;
      const box = node.getBoundingClientRect();
      if (box.width < 1 || box.height < 1 || !node.getClientRects().length) return null;
      return box;
    };
    const rounded = (n: number) => Math.round(n * 100) / 100;
    const nativeLabels = (node: Element): Element[] => {
      if (node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement
        || node instanceof HTMLButtonElement) return Array.from(node.labels ?? []);
      return [];
    };
    const withText = (node: Element) => Boolean(node.textContent?.trim());
    const visiblyNamedBy = (node: Element): boolean => {
      const r = visibleRect(node);
      return Boolean(r && r.height >= 8 && r.width >= 8 && !node.closest('.sr-only, .visually-hidden') && withText(node));
    };
    const referencedNodes = (node: Element) => (node.getAttribute('aria-labelledby') ?? '').split(/\s+/)
      .filter(Boolean).map(id => document.getElementById(id)).filter((el): el is HTMLElement => el !== null);
    const tags = new Set(['button','a','input','select','textarea','summary']);
    const roles = new Set(['button','link','checkbox','radio','switch','tab','combobox','menuitem','option','slider','spinbutton','textbox']);
    const checkable = new Set(['checkbox','radio']);
    const knownInputs = new Set(['text','search','email','password','tel','url','number','date','datetime-local','time',
      'month','week','file','checkbox','radio','range','color','button','submit','reset','image']);
    const editableKinds = new Set(['text','search','email','password','tel','url','number','date','datetime-local','time','month','week','file','select','textarea','textbox','combobox','spinbutton']);
    function zone(node: Element, kind: string) {
      if (dialog?.contains(node)) return 'dialog';
      if (node.closest('.tabbar')) return 'navigation-dock';
      if (node.closest('.rail')) return 'navigation-rail';
      if (node.matches('.skip-link')) return 'skip-link';
      if (node.closest('.topbar, .public-frame__header, .medical-id-page__masthead')) return 'header';
      if (node.closest('svg, .recharts-wrapper')) return 'chart';
      if (kind === 'link' && getComputedStyle(node).display === 'inline' && node.closest('p, li, td, dd')) return 'inline-link';
      if (node.closest('footer')) return 'footer';
      if (node.closest('table')) return 'table';
      return 'content';
    }
    const selector = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role], [tabindex][aria-label]';
    for (const node of document.querySelectorAll(selector)) {
      const tag = node.localName;
      const role = node.getAttribute('role') ?? '';
      const custom = node.hasAttribute('tabindex') && Number(node.getAttribute('tabindex')) >= 0 && node.hasAttribute('aria-label') && !tags.has(tag);
      if (!tags.has(tag) && !roles.has(role) && !custom) continue;
      if (tag === 'a' && !node.hasAttribute('href') && !roles.has(role)) continue;
      if ((role === 'option' && tag === 'option') || (tag === 'input' && (node as HTMLInputElement).type === 'hidden')) continue;

      const kind = tags.has(tag) ? (tag === 'a' ? 'link' : tag) : roles.has(role) ? role : 'named-focusable';
      const box = visibleRect(node);
      if (!box) { hidden++; continue; }
      if (node.matches(':disabled, [aria-disabled="true"]')) { disabled++; continue; }
      if (dialog && !dialog.contains(node)) { background++; continue; }
      const labels = nativeLabels(node);
      const nativeType = node instanceof HTMLInputElement ? node.type : '';
      // For a native checkbox/radio, clicking a visible associated label activates the same real control.
      const equivalents = checkable.has(nativeType) ? labels.map(visibleRect).filter((v): v is DOMRect => v !== null) : [];
      const target = [box, ...equivalents].reduce((best, candidate) =>
        Math.min(candidate.width, candidate.height) > Math.min(best.width, best.height) ? candidate : best, box);
      const key = zone(node, kind) + ':' + kind;
      const group = targetGroups[key] ??= { count:0, under44:0, minWidth:Infinity, minHeight:Infinity };
      group.count++;
      group.minWidth = Math.min(group.minWidth, rounded(target.width));
      group.minHeight = Math.min(group.minHeight, rounded(target.height));
      if (target.width < 44 || target.height < 44) group.under44++;

      const input = tag === 'select' || tag === 'textarea' ? tag
        : tag === 'input' ? knownInputs.has(nativeType) ? nativeType : 'other'
        : roles.has(role) ? role : '';
      if (!editableKinds.has(input)) continue;
      const fontPx = Number.parseFloat(getComputedStyle(node).fontSize);
      const named = labels.some(withText) || referencedNodes(node).some(withText) || Boolean(node.getAttribute('aria-label')?.trim());
      const visibleLabel = [...labels, ...referencedNodes(node)].some(visiblyNamedBy);
      const fields = inputs[input] ??= { count:0, below16:0, named:0, visibleLabel:0, inputModeDeclared:0, minFontPx:Infinity };
      fields.count++;
      if (named) fields.named++;
      if (visibleLabel) fields.visibleLabel++;
      if (node.hasAttribute('inputmode')) fields.inputModeDeclared++;
      if (Number.isFinite(fontPx)) {
        fields.minFontPx = Math.min(fields.minFontPx, rounded(fontPx));
        if (fontPx < 16) fields.below16++;
      }
    }
    // Caption text is visually meaningful although intentionally aria-hidden under the full navigation name.
    const dockCaptions = { shown:0, clipped:0, wrapped:0 };
    for (const caption of document.querySelectorAll('.tabbar [data-nav-label]')) {
      const rect = caption.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1 || getComputedStyle(caption).visibility !== 'visible') continue;
      dockCaptions.shown++;
      if (caption.scrollWidth > caption.clientWidth + 1) dockCaptions.clipped++;
      const range = document.createRange();
      range.selectNodeContents(caption);
      const fragments = Array.from(range.getClientRects()).filter(r => r.width > 0.5).sort((a,b) => a.top - b.top);
      let lines = 0;
      let lineEnd = -Infinity;
      for (const fragment of fragments) {
        if (fragment.top >= lineEnd - 0.5) lines++;
        lineEnd = Math.max(lineEnd, fragment.bottom);
      }
      if (lines > 1) dockCaptions.wrapped++;
    }
    const doc = document.documentElement;
    return {
      documentWidth: doc.clientWidth, documentScrollWidth: doc.scrollWidth,
      appWidthOverflow: Math.max(0, doc.scrollWidth - doc.clientWidth),
      direction: doc.dir === 'rtl' ? 'rtl' as const : 'ltr' as const,
      touchProfile: matchMedia('(pointer: coarse)').matches,
      unavailable: { disabled, background, hidden },
      targets: targetGroups, inputs, dockCaptions,
    };
  });
}
