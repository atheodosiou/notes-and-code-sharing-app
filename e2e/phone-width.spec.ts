import { expect, test, type Page } from '@playwright/test';
import { createItem, sendClip } from './helpers';

// iPhone 14 Pro.
test.use({ viewport: { width: 393, height: 852 } });

const long = 'withoutanyspaces'.repeat(7);

/** How far the page, or a table or dialog on it, can be pushed sideways. */
const sideways = (page: Page) =>
  page.evaluate(() =>
    Math.max(0, ...[document.documentElement, ...document.querySelectorAll('.table-wrap, .dialog')].map((e) => e.scrollWidth - e.clientWidth)),
  );

test('on a phone: nothing is wider than the screen, and fields do not make iOS zoom', async ({ page, request }) => {
  const { id } = await createItem(request, { type: 'note', title: long, tags: [long.slice(0, 40)], body: long });
  expect((await request.post(`/api/items/${id}/share`, { data: {} })).ok()).toBeTruthy();
  const gone = await createItem(request, { type: 'note', title: long, body: 'x' });
  await request.delete(`/api/items/${gone.id}`);
  await sendClip(request, long, long.slice(0, 60));

  for (const url of [`/i/${id}`, `/i/${id}/edit`, '/paste', '/shared', '/trash', '/settings']) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    expect(await sideways(page), url).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select, .cm-content[contenteditable=true]')]
        .filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16)
        .map((e) => e.outerHTML.slice(0, 80)),
    );
    expect(small, url).toEqual([]);
  }

  await page.goto(`/i/${id}`);
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await sideways(page), 'share dialog').toBeLessThanOrEqual(0);
});
