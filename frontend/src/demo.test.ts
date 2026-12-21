import { describe, it, expect, beforeEach } from 'vitest';
import { loadDB, resetDB } from './data/demo';
import { getSession, login, register, saveSession, verifyMfa, verifyOtp } from './api/client';
import i18n from './i18n';

describe('OneMed front-end demo data', () => {
  beforeEach(() => { resetDB(); saveSession(null); });

  it('seeds all six roles and realistic patient data', () => {
    const db = loadDB();
    const roles = new Set(db.users.map(u => u.role));
    expect([...roles].sort()).toEqual(['admin','doctor','hospital_admin','lab_staff','patient','pharmacy']);
    expect(db.patients.length).toBeGreaterThanOrEqual(2);
    expect(db.patients[0].bloodGroup).toMatch(/^[ABO][+-]$/);
    expect(db.patients[0].allergies.length).toBeGreaterThan(0);
    expect(db.records.length).toBeGreaterThan(5);
    expect(db.guidelines.length).toBeGreaterThan(3);
  });

  it('does not persist any emergency bearer or simulated public profile in browser demo storage', () => {
    expect(loadDB()).not.toHaveProperty('emergencyProfiles');
  });

  it('stores every collected patient field from registration', async () => {
    const r = await register({
      nameEn:'Field Test', nameAr:'حساب تجريبي', email:'fields@example.com', password:'Test!onemed1', role:'patient',
      phone:'01012345678', emergencyContact:{name:'Kin',relationship:'Sibling',phone:'01099998888'},
      patient:{ nationalId:'29001010109999', dateOfBirth:'1992-02-03', gender:'female', bloodGroup:'B+',
        city:'Alexandria', address:'Test street', allergies:['Penicillin'], chronicDiseases:['Asthma'] },
    });
    const db = loadDB();
    const user = db.users.find(u => u.email==='fields@example.com')!;
    const patient = db.patients.find(p => p.userId===user.uid)!;
    expect(r).toEqual({ requiresOtp: false });
    expect(user).toMatchObject({status:'active',name:'Field Test',nameEn:'Field Test',nameAr:'حساب تجريبي'});
    expect(user).not.toHaveProperty('pendingOtp');
    expect(getSession()).toBeNull();
    expect(patient.nationalId).toBe('29001010109999');
    expect(patient.dateOfBirth).toBe('1992-02-03');
    expect(patient.bloodGroup).toBe('B+');
    expect(patient.allergies).toEqual(['Penicillin']);
    expect(db).not.toHaveProperty("emergencyProfiles");
  });

  it('allows password-only demo sign-in and exposes no browser verification API', async () => {
    await expect(verifyOtp('unused', '')).rejects.toMatchObject({ status: 404 });
    await expect(verifyMfa('unused', '')).rejects.toMatchObject({ status: 404 });
    const result = await login('karim.doctor@example.com','Demo!onemedD1');
    expect(result.kind).toBe('session');
    expect(getSession()?.user.role).toBe('doctor');
  });

  it('has bilingual translations for key screens', () => {
    expect(i18n.getResource('en','translation','dashboard')).toBe('Dashboard');
    expect(i18n.getResource('ar','translation','dashboard')).toBe('لوحة التحكم');
    expect(i18n.getResource('ar','translation','callEmergency')).toContain('١٢٣');
  });
});
