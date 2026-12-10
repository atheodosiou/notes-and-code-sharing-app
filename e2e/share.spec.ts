import { expect, test, type Page } from '@playwright/test';
import { clipboard, createItem, phone, toast } from './helpers';

test.beforeEach(async ({ request }) => {
  await request.delete('/api/shares');
});

const snippet = (title: string) => ({
  type: 'snippet',
  title,
  body: 'Run this **carefully**.',
  tags: ['ops'],
  blocks: [{ id: 'a', language: 'Shell', filename: 'x.sh', code: 'echo shared-code' }],
});

/** Opens the dialog, switches the link on and returns the address. */
async function shareItem(page: Page, id: string) {
  await page.goto(`/i/${id}`);
  await page.getByRole('button', { name: 'Share' }).click();
  await page.getByRole('switch', { name: 'Public link' }).click();
  const field = page.getByRole('textbox', { name: 'Link' });
  await expect(field).toHaveValue(/\/s\/[\w-]{32}$/);
  return field.inputValue();
}

test('share an item, open it as a guest, stop it', async ({ page, browser, request }) => {
  const { id } = await createItem(request, snippet('Guest snippet'));
  const url = await shareItem(page, id);
  await page.getByRole('button', { name: 'Copy link' }).click();
  expect(await clipboard(page)).toBe(url);

  const guest = await (await browser.newContext({ viewport: phone })).newPage();
  const asked: string[] = [];
  guest.on('request', (r) => r.url().includes('/api/') && asked.push(new URL(r.url()).pathname));
  await guest.goto(url);
  await expect(guest.getByRole('heading', { name: 'Guest snippet' })).toBeVisible();
  await expect(guest.getByText('Shared · read-only')).toBeVisible();
  await expect(guest.getByText('link expires in 7 days')).toBeVisible();
  await expect(guest.getByRole('button', { name: /^Copy/ })).toBeVisible();
  await expect(guest.getByRole('navigation')).toHaveCount(0);
  // A guest's page calls the public address and nothing else.
  expect(asked).toEqual([expect.stringContaining('/api/public/s/')]);

  await page.getByRole('link', { name: 'All shared links' }).click();
  const row = page.getByRole('row', { name: /Guest snippet/ });
  await expect(row).toContainText('Opened once');
  await expect(row).toContainText('in 7 days');
  await row.getByRole('button', { name: 'Stop link to Guest snippet' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing is shared' })).toBeVisible();

  await guest.reload();
  await expect(guest.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
  await guest.close();
});

test('a one-time link works once and can be renewed', async ({ page, browser, request }) => {
  const { id } = await createItem(request, snippet('Once only'));
  const url = await shareItem(page, id);
  await page.getByRole('checkbox', { name: 'Expire after first view' }).click();
  await expect(page.getByRole('checkbox', { name: 'Expire after first view' })).toBeChecked();

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(url);
  await expect(guest.getByText('link works only once')).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();

  await page.goto('/shared');
  await page.getByRole('button', { name: 'Renew link to Once only' }).click();
  await expect(toast(page, 'New link copied')).toBeVisible();
  const next = await clipboard(page);
  expect(next).not.toBe(url);
  await guest.goto(next);
  await expect(guest.getByRole('heading', { name: 'Once only' })).toBeVisible();
  await guest.close();
});

test('on a phone: Shared links is in Browse', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/browse');
  await page.getByRole('link', { name: 'Shared links' }).click();
  await expect(page.getByRole('heading', { name: 'Shared links' })).toBeVisible();
});
