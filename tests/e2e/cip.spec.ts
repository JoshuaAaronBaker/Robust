import { choose } from './choices';
import { test, expect, type Page } from '@playwright/test';
import { Pool } from 'pg';

async function login(page: Page, role: 'admin' | 'employee') {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(`browser-${role}@test.local`);
  await page.getByLabel('Password', { exact: true }).fill('browser-test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
}

test('CIP employee hours, manager allowance, cost privacy, and overrun notification', async ({ browser }) => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const employeeContext = await browser.newContext();
  const adminContext = await browser.newContext();
  const employee = await employeeContext.newPage();
  const admin = await adminContext.newPage();
  let jobId: string | undefined;
  try {
    await login(employee, 'employee');
    await employee.goto('/jobs/new/service');
    await choose(employee, 'clientId', { label: 'Browser Test Client' });
    await choose(employee, 'categoryId', { label: 'Browser Maintenance' });
    await employee.getByRole('checkbox', { name: /CIP — contractual job/ }).check();
    await employee.getByRole('button', { name: 'Continue →', exact: true }).click();
    await choose(employee, 'nonBillableServiceCategory', 'conference_rooms');
    await choose(employee, 'nonBillableReason', 'conference_rooms/hardware_maintenance');
    await employee.getByLabel('What needs to be done?').fill('CIP annual conference room support');
    await employee.getByRole('button', { name: 'Continue →', exact: true }).click();
    await employee.getByLabel('Job or agreement reference').fill('Annual CIP agreement');
    await employee.getByRole('button', { name: 'Submit service ticket' }).click();
    await expect(employee).toHaveURL(/\/jobs\/[0-9a-f-]{36}\/service/);
    jobId = new URL(employee.url()).pathname.split('/')[2];
    const url = `/jobs/${jobId}/service`;
    await expect(employee.getByRole('heading', { name: 'CIP · Contract hours' })).toBeVisible();
    await expect(employee.getByText('Add allowance period', { exact: true })).toHaveCount(0);
    await login(admin, 'admin'); await admin.goto(url);
    await admin.getByRole('button', { name: 'Add allowance period', exact: true }).click();
    await admin.getByLabel('Period start').fill('2026-01-01');
    await admin.getByLabel('Period end').fill('2026-12-31');
    await admin.getByLabel('Allotted hours', { exact: true }).fill('2');
    await admin.getByRole('button', { name: 'Add allowance', exact: true }).click();
    await expect(admin.getByText('2.00 hrs').first()).toBeVisible();
    await admin.getByRole('button', { name: 'Save coverage decision' }).click();
    await expect(admin.getByText('Ready', { exact: true }).first()).toBeVisible();
    await employee.goto(`${url}?tab=labor`);
    await employee.getByLabel('Work date').fill('2026-12-09');
    await employee.getByLabel('Work performed', { exact: true }).fill('Contractual maintenance');
    await employee.getByLabel('Actual hours', { exact: true }).fill('3');
    await employee.getByRole('button', { name: 'Record work', exact: true }).click();
    await expect(employee.getByText('Allowance exceeded — administrator notified.', { exact: false })).toBeVisible();
    await expect(employee.getByText('1.00 hrs', { exact: true })).toBeVisible();
    await expect.poll(async () => (await pool.query("SELECT count(*)::int AS n FROM notifications WHERE job_id=$1 AND message LIKE 'CIP allowance exceeded%'", [jobId])).rows[0].n).toBeGreaterThan(0);
    await employee.goto(`${url}?tab=materials`);
    await employee.getByLabel('Material description').fill('Replacement HDMI cable');
    await employee.getByLabel('Quantity', { exact: true }).fill('2');
    await expect(employee.getByLabel('Actual unit cost', { exact: false })).toHaveCount(0);
    await employee.getByRole('button', { name: 'Record work', exact: true }).click();
    await expect(employee.locator('article > p').filter({ hasText: 'Replacement HDMI cable' }).first()).toBeVisible();
    await admin.goto(`${url}?tab=materials`);
    await admin.getByRole('button', { name: 'Correct entry', exact: true }).click();
    const correction = admin.locator('form').filter({ has: admin.getByRole('button', { name: 'Save correction', exact: true }) });
    await correction.getByLabel('Actual unit cost', { exact: false }).fill('12.35');
    await correction.getByLabel('Correction reason').fill('Supplier receipt received');
    await correction.getByRole('button', { name: 'Save correction', exact: true }).click();
    await expect(admin.getByText('$24.70', { exact: true })).toBeVisible();
    await employee.reload();
    await expect(employee.getByText(/12\.35|24\.70/)).toHaveCount(0);
    await employee.goto(`${url}?tab=activity`);
    await expect(employee.getByText(/unit cost unknown/)).toHaveCount(0);
    await admin.goto(`${url}?tab=activity`);
    await expect(admin.getByText(/unit cost unknown → 12\.35/)).toBeVisible();
    await employee.goto(`${url}?tab=overview`);
    await employee.screenshot({ path: 'test-results/cip-employee.png', fullPage: true });
    await admin.goto(url);
    await admin.screenshot({ path: 'test-results/cip-manager.png', fullPage: true });
  } finally {
    await employeeContext.close(); await adminContext.close();
    if (jobId) await pool.query('DELETE FROM jobs WHERE id=$1', [jobId]);
    await pool.end();
  }
});
