import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { and, eq, lt } from 'drizzle-orm';
import { LIMITS, PASSWORD_MIN } from '@notes/shared';
import type { Config } from './config.js';
import type { DB } from './db/client.js';
import { account, items, session, user, verification } from './db/schema.js';
import type { Mail, Mailer } from './mail.js';
import { unindexItems } from './services/search.js';

/** The cookie secret: from the environment, or one kept next to the database. */
function secretFor(config: Config): string {
  if (config.AUTH_SECRET) return config.AUTH_SECRET;
  if (config.DATABASE_PATH === ':memory:') return randomBytes(32).toString('hex');
  const file = path.join(path.dirname(path.resolve(config.DATABASE_PATH)), 'auth.secret');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
  return fs.readFileSync(file, 'utf8').trim();
}

/**
 * GitHub's picture, copied into the database: the pages may load nothing from
 * other sites. Any problem just means the initials are shown.
 */
async function githubAvatar(githubId: string): Promise<string | null> {
  try {
    const res = await fetch(`https://avatars.githubusercontent.com/u/${encodeURIComponent(githubId)}?s=96`, { signal: AbortSignal.timeout(5000) });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !/^image\/(png|jpeg|gif|webp)$/.test(type)) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    return bytes.length > 200_000 ? null : `data:${type};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

const cleanName = (name: unknown) => (typeof name === 'string' ? name.trim().slice(0, LIMITS.userName) : '');

export function createAccounts(db: DB, config: Config, mailer: Mailer, onDelete: (userId: string) => void, log: (err: unknown) => void) {
  // Not awaited: how long an answer takes must not tell whether an address has an account.
  const send = (mail: Mail) => void mailer(mail).catch(log);

  return betterAuth({
    baseURL: config.APP_URL,
    secret: secretFor(config),
    database: drizzleAdapter(db, { provider: 'sqlite', schema: { user, session, account, verification } }),
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      // The page answers the same either way; the owner of the address is told.
      onExistingUserSignUp: async ({ user: u }) => {
        send({ to: u.email, subject: 'You already have a Byteferry account', text: 'Someone tried to create an account with this address. If it was you, sign in or reset your password.', action: { label: 'Open Byteferry', url: `${config.APP_URL}/login` } });
      },
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({ user: u, url }) => {
        send({ to: u.email, subject: 'Reset your Byteferry password', text: 'Choose a new password. The link works for one hour.', action: { label: 'Choose a new password', url } });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // Signing in before activating sends the link again.
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 24 * 60 * 60,
      sendVerificationEmail: async ({ user: u, url }) => {
        send({ to: u.email, subject: 'Activate your Byteferry account', text: 'Confirm that this address is yours. The link works for 24 hours.', action: { label: 'Activate my account', url } });
      },
    },
    socialProviders:
      config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET
        ? { github: { clientId: config.GITHUB_CLIENT_ID, clientSecret: config.GITHUB_CLIENT_SECRET } }
        : {},
    // The same address becomes one account only when both sides have proven it.
    account: { accountLinking: { enabled: true, requireLocalEmailVerified: true } },
    user: {
      deleteUser: {
        enabled: true,
        beforeDelete: async (u) => {
          // Rows go with the user; the search index and open sessions do not.
          unindexItems(db, db.select({ id: items.id }).from(items).where(eq(items.userId, u.id)).all().map((r) => r.id));
          onDelete(u.id);
        },
      },
    },
    databaseHooks: {
      user: {
        create: { before: async (data) => ({ data: { ...data, name: cleanName(data.name), image: null } }) },
        update: {
          before: async (data) => {
            const next: Record<string, unknown> = { ...data };
            if ('name' in next) next.name = cleanName(next.name);
            // Only a picture we copied ourselves is ever stored.
            if (next.image && !String(next.image).startsWith('data:image/')) next.image = undefined;
            return { data: next };
          },
        },
      },
      account: {
        create: {
          after: async (created) => {
            if (created.providerId !== 'github') return;
            const image = await githubAvatar(created.accountId);
            if (image) db.update(user).set({ image }).where(eq(user.id, created.userId)).run();
          },
        },
      },
    },
    rateLimit: {
      enabled: config.NODE_ENV !== 'test',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: 8 },
        '/sign-up/email': { window: 3600, max: 5 },
        '/request-password-reset': { window: 3600, max: 4 },
        '/send-verification-email': { window: 3600, max: 4 },
      },
    },
    advanced: { ipAddress: { ipAddressHeaders: ['x-client-ip'] } },
  });
}

export type Accounts = ReturnType<typeof createAccounts>;

/** Sign-ups nobody activated are removed after a week, so the address is free again. */
export function purgeUnverified(db: DB, now = new Date()): number {
  const cutoff = new Date(now.getTime() - 7 * 86_400_000);
  return db.delete(user).where(and(eq(user.emailVerified, false), lt(user.createdAt, cutoff))).run().changes;
}
