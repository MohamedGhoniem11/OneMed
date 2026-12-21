import { act, type ReactNode, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { BackButton, Badge, Button, Card, Drawer, Field, IconButton, Input, Modal, Select, Switch, Tabs, ToastProvider, useToast,
  DataTable, StatStrip } from './ui';

describe('shared OneMed primitives', () => {
  let host: HTMLElement;
  let root: Root;
  const render = (node: ReactNode) => act(async () => root.render(node));

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('keeps switch labels, disabled state, and native checked semantics for both presentations', async () => {
    function Fixtures() {
      const [value, set] = useState(false);
      return <>
        <Switch label="Share initials" checked={value} onChange={set} name="initials"/>
        <Switch label="Find nearby" control="button" checked={value} onChange={set}/>
        <Switch label="Disabled" checked={false} onChange={set} disabled/>
      </>;
    }
    await render(<Fixtures/>);
    const native = host.querySelector<HTMLInputElement>('input[name="initials"]')!;
    const button = host.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    expect(native.labels?.[0]?.textContent).toBe('Share initials');
    expect(native.type).toBe('checkbox');
    expect(button.type).toBe('button');
    expect(button.getAttribute('aria-checked')).toBe('false');
    await act(async () => native.click());
    expect(native.checked).toBe(true);
    expect(button.getAttribute('aria-checked')).toBe('true');
    await act(async () => button.click());
    expect(native.checked).toBe(false);
    const disabled = host.querySelector<HTMLInputElement>('input:disabled')!;
    await act(async () => disabled.click());
    expect(disabled.checked).toBe(false);
  });

  it('types explicit buttons and preserves field labels, hints, errors and an existing ID', async () => {
    await render(<>
      <Button variant="primary">Save changes</Button>
      <IconButton aria-label="Close">X</IconButton>
      <Field label="Patient display name" hint="Only used in your account" error="Enter your display name">
        <Input id="known-field" name="displayName" aria-describedby="known-help"/>
      </Field>
      <Field label="Language"><Select name="language"><option>English</option></Select></Field>
    </>);
    const input = host.querySelector<HTMLInputElement>('#known-field')!;
    expect(input.labels?.[0]?.textContent).toBe('Patient display name');
    expect(input.getAttribute('aria-describedby')?.split(' ')).toEqual(['known-help','known-field-error','known-field-hint']);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(host.querySelector<HTMLSelectElement>('select')?.labels?.[0]?.textContent).toBe('Language');
    expect(host.querySelector<HTMLButtonElement>('.primary')?.type).toBe('button');
    expect(host.querySelector('.icon-btn')?.getAttribute('aria-label')).toBe('Close');
  });

  it('uses named focus when supplied and restores focus when leaving the dialog', async () => {
    function Demo() {
      const [open, setOpen] = useState(false);
      const initial = useRef<HTMLInputElement>(null);
      return <><Button onClick={() => setOpen(true)}>Open</Button>{open &&
        <Modal title="Choose" onClose={() => setOpen(false)} initialFocusRef={initial}>
          <Input ref={initial} name="search" aria-label="Search screens"/>
        </Modal>}</>;
    }
    await render(<Demo/>);
    const launch = host.querySelector<HTMLButtonElement>('button')!;
    launch.focus();
    await act(async () => launch.click());
    expect(document.activeElement?.getAttribute('name')).toBe('search');
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape' })); });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(launch);
  });

  it('adapts the shared bottom-sheet frame to keyboard geometry without intercepting zoom', async () => {
    const viewport = Object.assign(new EventTarget(), { height: 360, offsetTop: 12, scale: 1 });
    vi.stubGlobal('visualViewport', viewport);
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }));
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 0));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
    function Example() {
      const initial = useRef<HTMLInputElement>(null);
      return <Modal title="Find" initialFocusRef={initial} onClose={() => {}}>
        <Input ref={initial} aria-label="Search records"/>
      </Modal>;
    }
    await render(<Example/>);
    await act(async () => { await new Promise(resolve => window.setTimeout(resolve, 0)); });
    const frame = host.querySelector<HTMLElement>('.modal-layer')!;
    expect(frame.style.getPropertyValue('--keyboard-height')).toBe('360px');
    expect(frame.style.getPropertyValue('--keyboard-top')).toBe('12px');
    viewport.scale = 1.4;
    await act(async () => {
      viewport.dispatchEvent(new Event('resize'));
      await new Promise(resolve => window.setTimeout(resolve, 0));
    });
    expect(frame.style.getPropertyValue('--keyboard-height')).toBe('');
  });

  it('shares the dialog surface for drawers and retains table and navigation labels', async () => {
    await render(<MemoryRouter>
      <BackButton fallback="/" label="Back to records"/>
      <Drawer title="Source record" onClose={() => {}}>Notes</Drawer>
      <Card title="History"><Badge tone="red">Above recorded range</Badge></Card>
      <StatStrip label="Recorded results">
        <DataTable caption="Measurements" responsive="stack">
          <thead role="rowgroup"><tr role="row"><th role="columnheader">Time</th></tr></thead>
          <tbody role="rowgroup"><tr role="row"><td role="cell" data-label="Time">Today</td></tr></tbody>
        </DataTable>
      </StatStrip>
    </MemoryRouter>);
    expect(host.querySelector('.back-btn')?.getAttribute('aria-label')).toBe('Back to records');
    expect(host.querySelector('.drawer-layer > [role="dialog"]')).not.toBeNull();
    expect(host.querySelector('.card--headed .card-body .badge-label')?.textContent).toBe('Above recorded range');
    expect(host.querySelector('table.data-table--stack > caption')?.textContent).toBe('Measurements');
    expect(host.querySelector('.table-wrap')?.hasAttribute('tabindex')).toBe(false);
    await render(<DataTable caption="Scrolling measurements"><tbody><tr><td>Today</td></tr></tbody></DataTable>);
    expect(host.querySelector('.table-wrap')?.getAttribute('tabindex')).toBe('0');
  });

  it('moves horizontal tabs by physical arrow direction in an RTL context', async () => {
    function Example() {
      const [selected,set] = useState('first');
      return <div dir="rtl"><Tabs tabs={[{id:'first',label:'First'},{id:'second',label:'Second'}]} active={selected} onChange={set}/></div>;
    }
    await render(<Example/>);
    const first = host.querySelector<HTMLButtonElement>('[role="tab"]')!;
    first.focus();
    await act(async () => { first.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowLeft', bubbles:true })); });
    expect(document.activeElement?.textContent).toBe('Second');
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true');
  });

  it('announces a newly visible toast without adding decorative icon names', async () => {
    function Example() {
      const { toast } = useToast();
      return <Button onClick={() => toast('Change saved')}>Save</Button>;
    }
    await render(<ToastProvider><Example/></ToastProvider>);
    await act(async () => host.querySelector('button')!.click());
    const status = host.querySelector('.toast-stack[role="status"]')!;
    expect(status.textContent?.trim()).toBe('Change saved');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});
