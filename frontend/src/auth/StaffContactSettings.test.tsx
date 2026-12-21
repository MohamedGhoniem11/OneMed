import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../i18n';
import { StaffContactSettings } from './StaffContactSettings';

const mocked = vi.hoisted(() => ({
  save: vi.fn(),
  setUser: vi.fn(),
  user: { uid: 'fixture-role', role: 'lab_staff', institutionId: 'fixture-lab', name: 'Lab Example',
    email: 'lab@example.invalid', phone: '01000000000' },
}));
vi.mock('../api/client', async load => ({ ...await load<typeof import('../api/client')>(), updateMyProfile:mocked.save }));
vi.mock('./AuthContext', () => ({ useAuth: () => ({session:{user:mocked.user},setUser:mocked.setUser}) }));

describe('staff own account contact details', () => {
  let div:HTMLDivElement;
  let root:Root;
  const click = (label:string) => act(async () => {
    [...div.querySelectorAll('button')].find(button => button.textContent === label)!.click();
  });
  const type = (name:string, value:string) => {
    const field = div.querySelector('input[name="' + name + '"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,value);
    field.dispatchEvent(new Event('input',{bubbles:true}));
  };

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    setLang('en');
    vi.resetAllMocks();
    mocked.user.role = 'lab_staff';
    div = document.createElement('div');
    document.body.append(div);
    root = createRoot(div);
    await act(async () => root.render(<StaffContactSettings/>));
  });
  afterEach(async () => { await act(async () => root.unmount()); div.remove(); vi.unstubAllGlobals(); });

  it('lets the owner clear a contact number without guessing name spellings or changing identity', async () => {
    mocked.save.mockResolvedValue({ ...mocked.user, phone:'', role:'admin', institutionId: 'wrong' });
    await click('Clear contact number');
    expect(mocked.save).not.toHaveBeenCalled();
    await click('Save changes');
    expect(mocked.save).toHaveBeenCalledExactlyOnceWith({ phone: '' });
    expect(mocked.setUser).toHaveBeenCalledWith(expect.objectContaining({ role:'lab_staff', institutionId: 'fixture-lab', phone:'' }));
    expect(div.querySelector('[role="status"]')?.textContent).toBe('Saved');
  });

  it('does not save a partial bilingual name pair or replace the patient settings editor', async () => {
    await act(async () => type('nameEn','Edited Lab Example'));
    await click('Save changes');
    expect(div.querySelector('input[name="nameAr"]')?.getAttribute('aria-invalid')).toBe('true');
    expect(mocked.save).not.toHaveBeenCalled();
    mocked.user.role = 'patient';
    await act(async () => root.render(<StaffContactSettings/>));
    expect(div.innerHTML).toBe('');
  });
});
