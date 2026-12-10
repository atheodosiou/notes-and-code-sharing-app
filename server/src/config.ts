import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().default(3000),
    HOST: z.string().default('0.0.0.0'),
    /** SQLite file. ":memory:" is used by the tests. */
    DATABASE_PATH: z.string().default('./data/notes.db'),
    /** Nightly copies of the database go here. Empty turns backups off. */
    BACKUP_DIR: z.string().default(''),
    BACKUP_KEEP: z.coerce.number().int().min(1).default(14),
    /** Built frontend served by the server in production. */
    WEB_DIST: z.string().default('../web/dist'),

    /**
     * accounts: people sign up and sign in (email and password, or GitHub).
     * dev:      no login, every request is OWNER_EMAIL. Only for tests and your own machine.
     */
    AUTH_MODE: z.enum(['accounts', 'dev']).default('accounts'),
    OWNER_EMAIL: z.string().email().default('me@localhost.dev'),
    /** The address people open, e.g. https://byteferry.example.com. Used in emails and to check requests. */
    APP_URL: z.string().default(''),
    /** Signs session cookies. Left empty, one is made and kept next to the database. */
    AUTH_SECRET: z.string().default(''),
    /** From resend.com. Left empty in development, emails are printed in the terminal. */
    RESEND_API_KEY: z.string().default(''),
    MAIL_FROM: z.string().default(''),
    /** From a GitHub OAuth app. Both empty: no GitHub button. */
    GITHUB_CLIENT_ID: z.string().default(''),
    GITHUB_CLIENT_SECRET: z.string().default(''),
    /** How many proxies stand in front of the app (nginx: 1). Used to find the visitor's address. */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
  })
  .superRefine((env, ctx) => {
    const need = (key: string, message: string) => ctx.addIssue({ code: 'custom', path: [key], message });
    if (env.APP_URL && !/^https?:\/\/[^/]+\/?$/.test(env.APP_URL)) need('APP_URL', 'Only the address, like https://byteferry.example.com');
    if (env.AUTH_SECRET && env.AUTH_SECRET.length < 32) need('AUTH_SECRET', 'At least 32 characters');
    if (env.AUTH_MODE === 'accounts' && env.NODE_ENV === 'production') {
      if (!env.APP_URL) need('APP_URL', 'Required');
      if (!env.RESEND_API_KEY) need('RESEND_API_KEY', 'Required: without it nobody can activate an account');
      if (!env.MAIL_FROM) need('MAIL_FROM', 'Required, like Byteferry <hello@example.com>');
    }
  })
  .transform((env) => ({ ...env, APP_URL: (env.APP_URL || 'http://localhost:5173').replace(/\/$/, '') }));

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
