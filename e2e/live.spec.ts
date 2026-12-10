import { expect, test, type Page } from '@playwright/test';
import { createItem, phone, toast } from './helpers';

const snippet = {
  type: 'snippet',
  title: 'Pairing script',
  body: 'private notes',
  blocks: [{ id: 'a', language: 'Shell', filename: 'x.sh', code: 'echo start' }],
};

const editor = (page: Page) => page.getByRole('textbox', { name: 'Shared code' });

/** The end of the first line. */
async function typeAfter(page: Page, text: string) {
  await editor(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(text);
}

test('invite a guest, edit together, save, end', async ({ page, browser, request }) => {
  const { id } = await createItem(request, snippet);
  await page.goto(`/i/${id}`);
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(page).toHaveURL(/\/sessions\/[\w-]{24}$/);
  await expect(editor(page)).toContainText('echo start');
  const session = page.url().split('/').pop()!;

  const guest = await (await browser.newContext({ viewport: phone })).newPage();
  const asked: string[] = [];
  guest.on('request', (r) => r.url().includes('/api/') && asked.push(new URL(r.url()).pathname));
  await guest.goto(`/live/${session}`);
  await guest.getByRole('textbox', { name: 'Your name' }).fill('Sam');
  await guest.getByRole('button', { name: 'Ask to join' }).click();
  await expect(guest.getByRole('heading', { name: 'Waiting for the host' })).toBeVisible();
  await expect(guest.getByText('echo start')).toHaveCount(0);

  await page.getByRole('button', { name: 'Let in' }).click();
  await expect(editor(guest)).toContainText('echo start');
  await expect(guest.getByText('Live · you can edit')).toBeVisible();
  await expect(guest.getByRole('navigation')).toHaveCount(0);

  await typeAfter(guest, ' from-guest');
  await expect(editor(page)).toContainText('echo start from-guest');
  // Each side sees who else is there.
  await expect(page.getByRole('list', { name: 'Guests' }).getByRole('img', { name: 'Connected' })).toBeVisible();
  await expect(guest.getByRole('list', { name: 'Also here' })).toContainText('Host');

  await page.getByRole('button', { name: 'View only' }).click();
  await expect(guest.getByText('Live · view only')).toBeVisible();
  await expect(editor(guest)).toHaveAttribute('contenteditable', 'false');
  await typeAfter(page, ' from-host');
  await expect(editor(guest)).toContainText('from-guest from-host');

  await page.getByRole('button', { name: 'Save to original' }).click();
  await expect(toast(page, 'Saved to the original')).toBeVisible();
  const saved = (await (await request.get(`/api/items/${id}`)).json()) as { blocks: { code: string }[] };
  expect(saved.blocks[0]!.code).toBe('echo start from-guest from-host');

  await page.getByRole('button', { name: 'End', exact: true }).click();
  await page.getByRole('button', { name: 'End session' }).click();
  await expect(page).toHaveURL(/\/sessions$/);
  await expect(guest.getByRole('heading', { name: 'This live session has ended' })).toBeVisible();

  // The guest page never asked anything about the owner's data.
  expect(asked.filter((p) => !p.startsWith('/api/public/'))).toEqual([]);
  await guest.context().close();
});

test('a denied guest sees nothing', async ({ page, browser, request }) => {
  const res = await request.post('/api/live', { data: {} });
  const { id } = (await res.json()) as { id: string };
  await page.goto(`/sessions/${id}`);
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`/live/${id}`);
  await guest.getByRole('textbox', { name: 'Your name' }).fill('Stranger');
  await guest.getByRole('button', { name: 'Ask to join' }).click();
  await page.getByRole('button', { name: 'Deny' }).click();
  await expect(guest.getByRole('heading', { name: 'The host did not let you in' })).toBeVisible();
  await expect(editor(guest)).toHaveCount(0);
  await guest.context().close();
});
