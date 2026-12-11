import { expect, test } from '@playwright/test';
import { clearClips, createItem, desktop, phone, sendClip } from './helpers';

test('tick a task in a note without opening the editor', async ({ page, request }) => {
  const { id } = await createItem(request, { type: 'note', title: 'Chores', body: 'Today\n\n- [ ] water plants\n- [x] take out trash\n' });
  await page.goto(`/i/${id}`);
  const first = page.locator('.md li', { hasText: 'water plants' }).getByRole('checkbox');
  await first.click();
  await expect(first).toBeChecked();
  await page.reload();
  await expect(first).toBeChecked();
  const saved = await (await request.get(`/api/items/${id}`)).json();
  expect(saved.body).toBe('Today\n\n- [x] water plants\n- [x] take out trash\n');
});

test('leaving the editor with changes asks first', async ({ page, request }) => {
  const { id } = await createItem(request, { type: 'note', title: 'Keep me', body: 'text' });
  await page.setViewportSize(desktop);
  await page.goto(`/i/${id}/edit`);
  const title = page.locator('.editor input').first();
  await title.fill('Changed');
  await page.getByRole('link', { name: 'Back' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(title).toHaveValue('Changed');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('heading', { name: 'Keep me' })).toBeVisible();
});

test('delete one clip, and save another with its first line as the title', async ({ page, request }) => {
  await clearClips(request);
  await sendClip(request, 'first clip');
  await sendClip(request, 'second clip\nmore');
  await page.goto('/paste');
  await page.locator('.clip', { hasText: 'first clip' }).getByRole('button', { name: 'Delete clip' }).click();
  await expect(page.locator('.clip')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save as item' }).click();
  await expect(page.locator('.editor input').first()).toHaveValue('second clip');
});

test('on a phone: the back button names the list you came from', async ({ page, request }) => {
  const { id } = await createItem(request, { type: 'note', title: 'Where was I', body: 'x' });
  await page.setViewportSize(phone);
  await page.goto(`/i/${id}`);
  await expect(page.locator('.back-link')).toHaveText('All items');
  await page.goto(`/i/${id}?view=notes`);
  await expect(page.locator('.back-link')).toHaveText('Notes');
});

test('Settings stops where its content ends', async ({ page }) => {
  await page.setViewportSize(desktop);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(desktop.height);
});
