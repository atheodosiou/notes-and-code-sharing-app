import { expect, test, type APIRequestContext } from '@playwright/test';
import { createItem, phone } from './helpers';

const reset = (request: APIRequestContext) =>
  request.patch('/api/settings', {
    data: { theme: 'system', textSize: 'default', newType: 'snippet', language: '', tabSize: 4, wrap: false, lineNumbers: true, shareLifetime: '7d', clipHours: 24, trashDays: 30 },
  });
test.beforeEach(({ request }) => reset(request));
test.afterAll(({ request }) => reset(request));

test('settings follow you to another browser', async ({ page, browser }) => {
  await page.goto('/settings');
  const theme = page.getByRole('group', { name: 'Theme' });
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/settings') && r.request().method() === 'PATCH');
  await theme.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await saved;

  const other = await (await browser.newContext({ colorScheme: 'light' })).newPage();
  await other.goto('/');
  await expect(other.locator('html')).toHaveAttribute('data-theme', 'dark');
  await other.context().close();
});

test('editor and retention choices are used', async ({ page, request }) => {
  await page.goto('/settings');
  await page.getByRole('group', { name: 'New items start as' }).getByRole('button', { name: 'Note' }).click();
  await page.getByRole('group', { name: 'Trash keeps items' }).getByRole('button', { name: '7 days' }).click();
  await page.getByRole('group', { name: 'New share links expire after' }).getByRole('button', { name: '1 hour' }).click();
  await page.getByRole('switch', { name: 'Line numbers' }).click();

  await page.goto('/new');
  await expect(page.getByRole('button', { name: 'Note' })).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/trash');
  await expect(page.getByText('Items stay here for 7 days')).toBeVisible();

  const { id } = await createItem(request, { type: 'snippet', title: 'No numbers', blocks: [{ id: 'a', language: 'Shell', filename: '', code: 'echo 1' }] });
  await page.goto(`/i/${id}/edit`);
  await expect(page.getByRole('textbox', { name: 'Code 1' })).toBeVisible();
  await expect(page.locator('.cm-lineNumbers')).toHaveCount(0);

  await page.goto(`/i/${id}`);
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('button', { name: '1 hour' })).toHaveAttribute('aria-pressed', 'true');
});

test('on a phone: Settings is in Browse', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/browse');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});
