import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

// Runs against the built app: `pnpm build` first, or just `pnpm e2e`.
const port = 3210;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-e2e-'));

export default defineConfig({
  testDir: './e2e',
  // One server and one database for all tests, so one at a time.
  workers: 1,
  use: {
    baseURL: `http://localhost:${port}`,
    // Uses the browser already on the machine. PW_CHANNEL=chrome (or chromium) picks another.
    channel: process.env.PW_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
    permissions: ['clipboard-read', 'clipboard-write'],
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node server/dist/index.js',
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    env: {
      PORT: String(port),
      AUTH_MODE: 'dev',
      NODE_ENV: 'development',
      DATABASE_PATH: path.join(data, 'notes.db'),
      WEB_DIST: path.resolve('web/dist'),
    },
  },
});
