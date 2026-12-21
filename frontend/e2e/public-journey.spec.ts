import { expect, expectNoOverflow, test } from './fixtures';

test('public actions reach their destinations and an unknown address offers a safe way home', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(main.getByTestId('public-emergency-demo').locator('a,button,input,iframe')).toHaveCount(0);
  for (const id of ['features', 'emergency-id', 'how-it-works']) {
    const link = page.locator(`a[href="#${id}"]:visible`).first();
    if (id === 'how-it-works' || (page.viewportSize()?.width ?? 0) > 800) {
      await link.click();
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
    }
    // The public index intentionally hides at 800px; page sections remain accessible by scrolling.
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
  await page.locator('a[href="/login"]:visible').first().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Privacy Policy' }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Privacy Policy', level: 1 })).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Terms of Use' }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await page.goto('/one-med-page-does-not-exist');
  await expect(page.getByRole('main').getByRole('heading', { name: '404' })).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole('main').getByRole('link', { name: 'Home' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole('main').getByRole('link', { name: 'Create an account' }).first().click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByLabel('Role', { exact: true })).toBeVisible();
  await expectNoOverflow(page);
});
