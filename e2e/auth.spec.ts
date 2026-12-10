import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// The other tests run without a login. This one needs its own server with accounts on.
const port = 3211;
const base = `http://localhost:${port}`;
const PASSWORD = 'a long enough password';
/** Set SHOTS to a folder to keep screenshots of the screens. */
const shots = process.env.SHOTS;

let server: ChildProcess;
let output = '';

test.use({ baseURL: base });

test.beforeAll(async () => {
  server = spawn('node', ['server/dist/index.js'], {
    env: {
      ...process.env,
      PORT: String(port),
      APP_URL: base,
      AUTH_MODE: 'accounts',
      NODE_ENV: 'development',
      RESEND_API_KEY: '',
      DATABASE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'notes-e2e-auth-')), 'notes.db'),
      WEB_DIST: path.resolve('web/dist'),
    },
  });
  server.stdout!.on('data', (d) => (output += d));
  await expect.poll(async () => (await fetch(`${base}/api/health`).catch(() => null))?.ok ?? false).toBe(true);
});
test.afterAll(() => {
  server.kill();
});

/** The link in the newest "email" with this subject, as printed by the server. */
async function emailedLink(subject: string): Promise<string> {
  const find = () => output.split(subject)[1] !== undefined && /http\S+/.exec(output.split(subject).at(-1)!)?.[0];
  await expect.poll(() => !!find(), { message: subject }).toBe(true);
  return find() as string;
}

async function shoot(page: Page, name: string) {
  if (!shots) return;
  for (const [size, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
    await page.setViewportSize(viewport);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: path.join(shots, `auth-${name}-${size}-${scheme}.png`), fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

test('sign up, activate, sign out, reset the password and delete the account', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await shoot(page, 'login');

  await page.getByRole('link', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Create account' })).toBeVisible();
  await page.getByLabel('Full name').fill('Maria Papadopoulou');
  await page.getByLabel('Email').fill('maria@example.com');
  await page.getByLabel('Password').fill(PASSWORD);
  await shoot(page, 'register');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  // The link activates the account and signs in.
  await page.goto(await emailedLink('Activate your Byteferry account'));
  await expect(page).toHaveURL(`${base}/`);
  await expect(page.getByRole('link', { name: /Maria Papadopoulou/ })).toContainText('MP');
  await shoot(page, 'home');

  await page.getByRole('link', { name: /Maria Papadopoulou/ }).click();
  const account = page.getByRole('region', { name: 'Account' });
  await expect(account.getByText('maria@example.com')).toBeVisible();
  await shoot(page, 'account');
  await account.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Forgot password' })).toBeVisible();
  await page.getByLabel('Email').fill('maria@example.com');
  await page.getByRole('button', { name: 'Send the link' }).click();
  await page.goto(await emailedLink('Reset your Byteferry password'));
  await page.getByLabel('New password').fill('another long password');
  await page.getByRole('button', { name: 'Save password' }).click();
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  await page.getByLabel('Email').fill('maria@example.com');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Password').fill('another long password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(`${base}/`);

  await page.goto('/settings');
  await account.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByLabel('Your password').fill('another long password');
  await dialog.getByRole('button', { name: 'Delete account' }).click();
  await expect(page).toHaveURL(/\/register$/);
  expect(errors).toEqual([]);
});
