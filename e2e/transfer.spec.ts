import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { createItem } from './helpers';

test('export, then import files', async ({ page, request }) => {
  await createItem(request, { type: 'note', title: 'Export me', body: 'hello' });
  await page.goto('/settings');

  const download = async (name: string) => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name }).click()]);
    return { name: file.suggestedFilename(), data: fs.readFileSync(await file.path()) };
  };
  const json = await download('JSON');
  expect(json.name).toMatch(/^byteferry-.*\.json$/);
  expect(json.data.toString()).toContain('Export me');
  const zip = await download('Markdown .zip');
  expect(zip.name).toMatch(/\.zip$/);
  expect(zip.data.subarray(0, 2).toString()).toBe('PK');

  await page.getByLabel('Files to import').setInputFiles([
    { name: 'From disk.md', mimeType: 'text/markdown', buffer: Buffer.from('# Hi\n\nfrom a file') },
    { name: 'picture.png', mimeType: 'image/png', buffer: Buffer.from('x') },
  ]);
  const status = page.getByRole('region', { name: 'Your data' }).getByRole('status');
  await expect(status).toContainText('Imported 1 item.');
  await expect(status).toContainText('picture.png');
  await page.goto('/');
  await expect(page.getByText('From disk').first()).toBeVisible();
});
