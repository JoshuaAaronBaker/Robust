import { test, expect } from '@playwright/test';
import { Pool } from 'pg';
import { choose } from './choices';

test('consistent controls across jobs and settings; keyboard selection and guided intake on mobile', async ({ page }) => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const categoryId = (await pool.query("INSERT INTO client_categories(name,is_billable) VALUES('Interface billable',true) RETURNING id")).rows[0].id;
  try {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill('browser-admin@test.local');
  await page.getByLabel('Password', { exact: true }).fill('browser-test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const route of ['/', '/jobs', '/admin/users', '/admin/config/approvals', '/admin/config/catalog', '/admin/config/estimate-templates', '/admin/config/vendors', '/admin/config/project-types', '/admin/config/production-types', '/admin/config/client-categories', '/admin/config/stage-options']) {
    const response = await page.goto(route);
    expect(response?.status(), route).toBe(200);
    await expect(page.locator('select, details'), route).toHaveCount(0);
  }
  await page.goto('/jobs/new');
  await expect(page.getByRole('heading', { name: 'What kind of work?' })).toBeVisible();
  await page.getByRole('link', { name: /New project →/ }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Continue →', exact: true }).click();
  await expect(page.getByText('Complete the required choices and fields in this step to continue.')).toBeVisible();
  await page.getByRole('button', { name: 'Choose Client', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('No matching client');
  await expect(page.getByText('No matches. Try a different search.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Choose Client', exact: true })).toBeFocused();
  await choose(page, 'clientId', { label: 'Browser Test Client' });
  await page.getByLabel('Contact name', { exact: true }).fill('Preserve this contact');
  await page.getByRole('button', { name: 'Continue →', exact: true }).click();
  await page.getByLabel('What work is needed?', { exact: true }).fill('Check room sound');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByLabel('Contact name', { exact: true })).toHaveValue('Preserve this contact');
  await page.getByRole('button', { name: 'Continue →', exact: true }).click();
  await expect(page.getByLabel('What work is needed?', { exact: true })).toHaveValue('Check room sound');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/guided-intake-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: 'test-results/guided-intake-desktop.png', fullPage: true });
  await page.goto('/jobs/new/service');
  await choose(page, 'clientId', { label: 'Browser Test Client' });
  await choose(page, 'categoryId', { label: 'Browser Maintenance' });
  await page.getByRole('button', { name: 'Continue →', exact: true }).click();
  await choose(page, 'nonBillableServiceCategory', 'conference_rooms');
  await choose(page, 'nonBillableReason', 'conference_rooms/hardware_maintenance');
  await choose(page, 'nonBillableServiceCategory', 'tv_channels');
  await page.getByRole('button', { name: 'Continue →', exact: true }).click();
  await expect(page.getByText('Complete the required choices and fields in this step to continue.')).toBeVisible();
  expect(errors).toEqual([]);
  } finally { await pool.query('DELETE FROM client_categories WHERE id=$1', [categoryId]); await pool.end(); }
});
