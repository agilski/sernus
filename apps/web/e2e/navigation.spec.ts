import { messages } from '@sernus/i18n';
import { expect, test } from '@playwright/test';

const en = messages.en;

test('a visitor at / is sent to /en and sees the home page in English', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1, name: en.common.appName })).toBeVisible();
  await expect(page.getByText(en.customer.home.tagline)).toBeVisible();
});

test('the customer tabs move between pages and keep the locale', async ({ page }) => {
  await page.goto('/en');

  await page.getByRole('link', { name: en.customer.tabs.providers }).click();

  await expect(page).toHaveURL(/\/en\/providers$/);
  await expect(page.getByRole('heading', { level: 1, name: en.customer.tabs.providers })).toBeVisible();
});

test('an unknown customer page answers 404 with the translated page and a way home', async ({ page }) => {
  const response = await page.goto('/en/no-such-page');

  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: en.common.notFound.title })).toBeVisible();
  await page.getByRole('link', { name: en.common.notFound.home }).click();
  await expect(page).toHaveURL(/\/en$/);
});

test('the provider and admin apps have no locale in their URLs', async ({ page }) => {
  await page.goto('/provider');
  await expect(page).toHaveURL(/\/provider$/);
  await expect(page.getByRole('heading', { level: 1, name: en.provider.dispatch.pending })).toBeVisible();

  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { level: 1, name: en.admin.home.title })).toBeVisible();
});
