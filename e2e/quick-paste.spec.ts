import { expect, test } from '@playwright/test';
import { clearClips, clipboard, phone, sendClip, toast } from './helpers';

test.beforeEach(async ({ request }) => {
  await clearClips(request);
});

test('send, copy, save as item and clear', async ({ page }) => {
  await page.goto('/paste');
  const box = page.getByRole('textbox', { name: 'Text to send' });
  await box.fill('SELECT * FROM users;');
  await box.press('Control+Enter');
  await expect(box).toHaveValue('');
  const clip = page.locator('.clip').filter({ hasText: 'SELECT * FROM users;' });
  await expect(clip).toContainText('sql');
  await expect(clip).toContainText('Deletes in 24 h');

  await clip.getByRole('button', { name: 'Copy' }).click();
  await expect(toast(page, 'Copied to clipboard')).toBeVisible();
  expect(await clipboard(page)).toBe('SELECT * FROM users;');

  await clip.getByRole('button', { name: 'Save as item' }).click();
  await expect(page).toHaveURL(/\/new\?type=snippet/);
  await expect(page.getByRole('textbox', { name: 'Code 1' })).toContainText('SELECT * FROM users;');
  await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('SQL');

  await page.goto('/paste');
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Clear all' }).click();
  await expect(page.getByRole('heading', { name: 'No clips yet' })).toBeVisible();
});

test('the sidebar counts clips from other devices until you look', async ({ page, request }) => {
  await page.goto('/');
  await sendClip(request, 'one');
  await sendClip(request, 'two');
  await page.reload();
  const link = page.getByRole('link', { name: /Quick paste/ });
  await expect(link).toContainText('2 new');
  await link.click();
  await expect(page.locator('.clip')).toHaveCount(2);
  await page.getByRole('link', { name: /All items/ }).click();
  await expect(link).not.toContainText('new');
});

test('on a phone: found in Browse, Paste reads the clipboard', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/browse');
  await page.getByRole('link', { name: /Quick paste/ }).click();
  await page.evaluate(() => navigator.clipboard.writeText('from the phone clipboard'));
  await page.getByRole('button', { name: 'Paste' }).click();
  await expect(page.getByRole('textbox', { name: 'Text to send' })).toHaveValue('from the phone clipboard');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.clip')).toContainText('from the phone clipboard');
});
