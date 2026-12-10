import { expect, test } from '@playwright/test';
import { clipboard, createItem, toast } from './helpers';

test.beforeAll(async ({ request }) => {
  await createItem(request, { type: 'note', title: 'Palette note', body: 'about zebras' });
  await createItem(request, {
    type: 'snippet',
    title: 'Palette snippet',
    blocks: [{ id: 'a', language: 'Shell', filename: '', code: 'echo from-the-palette' }],
  });
});

test('Enter copies a snippet, Ctrl Enter opens it', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette.getByText('Recent and actions')).toBeVisible();
  await expect(palette.getByRole('option', { name: /New snippet/ })).toBeVisible();

  await page.keyboard.type('from-the-palette');
  await expect(palette.getByText('1 result')).toBeVisible();
  await expect(palette.getByRole('option', { name: /Palette snippet/ })).toContainText('Enter to copy');
  await page.keyboard.press('Enter');
  await expect(toast(page, 'Copied to clipboard')).toBeVisible();
  await expect(palette).toBeHidden();
  expect(await clipboard(page)).toBe('echo from-the-palette');

  await page.keyboard.press('Control+k');
  await page.keyboard.type('from-the-palette');
  await expect(palette.getByText('1 result')).toBeVisible();
  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('heading', { name: 'Palette snippet' })).toBeVisible();
});

test('opens notes, runs actions, closes with Esc', async ({ page }) => {
  await page.goto('/');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await page.keyboard.press('Control+k');
  await page.keyboard.type('zebras');
  await expect(palette.getByRole('option', { name: /Palette note/ })).toContainText('Enter to open');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Palette note' })).toBeVisible();

  await page.keyboard.press('Control+k');
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  // From inside the editor of one item, "New note" starts empty.
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('Palette note');
  await page.keyboard.press('Control+k');
  await palette.getByRole('option', { name: /New note/ }).click();
  await expect(page).toHaveURL(/\/new\?type=note/);
  await expect(page.getByLabel('Title')).toHaveValue('');

  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const before = await theme();
  await page.keyboard.press('Control+k');
  await palette.getByRole('option', { name: /Switch theme/ }).click();
  expect(await theme()).not.toBe(before);
});
