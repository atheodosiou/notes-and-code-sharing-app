import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const phone = { width: 390, height: 844 };
export const desktop = { width: 1440, height: 900 };

export const clearClips = (request: APIRequestContext) => request.delete('/api/clips');

export async function sendClip(request: APIRequestContext, body: string, device = 'Home PC') {
  const res = await request.post('/api/clips', { data: { body }, headers: { 'x-device-name': encodeURIComponent(device) } });
  expect(res.ok()).toBeTruthy();
}

export async function createItem(request: APIRequestContext, data: Record<string, unknown>) {
  const res = await request.post('/api/items', { data });
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as { id: string };
}

export const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

/** The visible toast. Its text is also read out to screen readers, so match the title only. */
export const toast = (page: Page, text: string) => page.locator('.toast__title', { hasText: text });
