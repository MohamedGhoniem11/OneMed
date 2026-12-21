import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { SYNTHETIC } from '../../scripts/seed.mjs';
import { login } from './admin-fixtures';
import { releaseLabActors } from './care-journey-seed.mjs';

const actor = (id:string) => {
  const found = SYNTHETIC.users.find((entry:{uid:string})=>entry.uid===id);
  if (!found) throw Error('Missing isolated browser account');
  return found;
};
const submit = async (page:Page, click:()=>Promise<void>)=>{
  const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/records/manual' && r.request().method()==='POST'), click()]);
  expect(response.status()).toBe(201);
  return (await response.json()).record;
};
test('lab manual and batch publication preserve the entered observation date, never submission time', async ({page},info)=>{
  test.setTimeout(70_000);
  const subject=releaseLabActors[info.project.name];
  if (!subject) throw Error('Missing isolated lab recipient');
  await login(page,actor('user_lab_staff'),'/app/lab');
  await page.getByRole('tab',{name:'Manual Entry'}).click();
  const panel=page.getByRole('tabpanel');
  await panel.getByLabel('Patient',{exact:true}).selectOption({label:subject.name});
  await panel.getByLabel('Test name',{exact:true}).fill('Synthetic dated marker');
  await panel.getByLabel('Value',{exact:true}).fill('4');
  await panel.getByLabel('Unit',{exact:true}).fill('mg/L');
  const obs=panel.getByLabel('Observation date');
  const save=panel.getByRole('button',{name:'Save entry'});
  await expect(obs).toHaveValue('');
  await expect(save).toBeDisabled();
  await obs.fill('2999-01-01');
  await expect(save).toBeDisabled();
  await obs.fill('2024-02-29');
  expect((await submit(page,()=>save.click())).observedAt).toBe('2024-02-29');
  await expect(page.getByRole('tab',{name:'Medical Records',exact:true})).toHaveAttribute('aria-selected','true');
  await page.getByRole('tab',{name:'Batch Import'}).click();
  await panel.getByLabel('Patient',{exact:true}).selectOption({label:subject.name});
  await panel.getByLabel('Paste CSV / JSON batch').fill('Synthetic batch marker,7,mg/L,6-9');
  const batch=panel.getByRole('button',{name:'Import batch'});
  await expect(batch).toBeDisabled();
  await obs.fill('2024-03-01');
  await batch.click();
  await expect(obs).toHaveValue('2024-03-01');
  expect((await submit(page,()=>panel.getByRole('button',{name:'Confirm & Link to Patient'}).click())).observedAt).toBe('2024-03-01');
});
test('patient and doctor Vitals filters retain real API vital records', async ({page,browser,baseURL},info)=>{
  test.setTimeout(100_000); // Two authentic sign-ins and WebKit context shutdown share one budget.
  const patient=actor('user_patient_1');
  await login(page,patient,'/app/patient');
  await page.goto('/app/patient/records');
  await page.getByRole('button',{name:'Vitals',exact:true}).click();
  await expect(page.getByRole('table').locator('tbody').getByText(/^(Vital signs|Blood pressure)$/i).first()).toBeVisible();
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor }=info.project.use;
  const context=await browser.newContext({baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor});
  try {
    const doctor=await context.newPage();
    await login(doctor,actor('user_doctor_1'),'/app/doctor');
    await doctor.goto('/app/doctor/patients/'+patient.uid);
    await doctor.getByRole('button',{name:'Vitals',exact:true}).click();
    await expect(doctor.locator('.timeline').getByText(/^(Vital signs|Blood pressure)$/i).first()).toBeVisible();
  } finally { await context.close(); }
});
