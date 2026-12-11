import { type Page, type Locator } from '@playwright/test';

export async function choose(page: Page | Locator, name: string, option: string | { label: string }) {
  const field = page.locator(`[data-choice="${name}"]`).filter({ visible: true });
  await field.waitFor({ state: 'visible' });
  if (await field.locator('input[type="radio"]').count()) {
    if (typeof option === 'string') await field.locator(`input[type="radio"][value="${option}"]`).check();
    else await field.getByRole('radio', { name: option.label, exact: true }).check();
  } else {
    await field.getByRole('button', { name: /^Choose / }).click();
    const dialog = field.getByRole('dialog');
    if (typeof option === 'string') await dialog.locator(`button[data-value="${option}"]`).click();
    else { await dialog.getByRole('textbox').fill(option.label); await dialog.getByRole('button', { name: option.label, exact: true }).click(); }
  }
}
