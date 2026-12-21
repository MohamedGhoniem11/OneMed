import { describe, it, expect } from 'vitest';
import { navByRole, roleHome, searchTarget, roleLabelKey, navItemsFor, sectionForPath } from './nav';

describe('role navigation map', () => {
  it('covers all six roles with unique in-app routes', () => {
    expect(Object.keys(navByRole).sort()).toEqual(['admin','doctor','hospital_admin','lab_staff','patient','pharmacy']);
    for (const [role, items] of Object.entries(navByRole)) {
      const paths = items.map(i => i.to);
      expect(new Set(paths).size).toBe(paths.length);
      expect(paths.every(p => p.startsWith('/app'))).toBe(true);
      expect(roleHome[role as keyof typeof roleHome]).toMatch(/^\/app/);
      expect(searchTarget[role as keyof typeof searchTarget]).toMatch(/^\/app/);
    }
  });

  it('keeps the hospital and platform management screens in separate role menus', () => {
    expect(navByRole.hospital_admin.map(item => item.to)).toEqual([
      '/app/hospital', '/app/hospital/doctors', '/app/hospital/patients', '/app/hospital/departments',
      '/app/hospital/staff', '/app/hospital/audit', '/app/hospital/settings',
    ]);
    expect(navByRole.admin.map(item => item.to)).toEqual([
      '/app/admin', '/app/admin/organizations', '/app/admin/users', '/app/admin/audit', '/app/admin/integrations',
    ]);
    expect(navByRole.patient.some(item => /^\/app\/(admin|hospital)/.test(item.to))).toBe(false);
  });

  it('shows one canonical Notifications item per role without dropping the shared route title', () => {
    expect(navItemsFor('patient').filter(item => item.label === 'notifications').map(item => item.to))
      .toEqual(['/app/patient/notifications']);
    expect(navItemsFor('doctor').filter(item => item.label === 'notifications').map(item => item.to))
      .toEqual(['/app/notifications']);
    expect(sectionForPath('patient', '/app/notifications')).toEqual({ titleKey: 'notifications', backTo: null });
    expect(roleLabelKey('lab_staff')).toBe('labStaff');
  });
});
