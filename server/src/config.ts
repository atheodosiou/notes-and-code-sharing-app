import { z } from 'zod';

const list = z
  .string()
  .default('')
  .transform((s) =>
    s
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  );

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
     * dev:        no login, every request is OWNER_EMAIL. Only for your own machine.
     * cloudflare: the app sits behind Cloudflare Access; each request must carry
     *             a valid Cf-Access-Jwt-Assertion for an email in ALLOWED_EMAILS.
     * Phase 2 adds in-app logins (Google, GitHub, ...) next to these.
     */
    AUTH_MODE: z.enum(['dev', 'cloudflare']).default('dev'),
    OWNER_EMAIL: z.string().email().default('me@localhost.dev'),
    ALLOWED_EMAILS: list,
    /** Shown to guests as "Shared by <name>" on public links. */
    SHARE_NAME: z.string().trim().max(60).default(''),
    /** e.g. "yourteam" for yourteam.cloudflareaccess.com */
    CF_ACCESS_TEAM: z.string().default(''),
    /** The Application Audience (AUD) tag from the Access application. */
    CF_ACCESS_AUD: z.string().default(''),
  })
  .superRefine((env, ctx) => {
    if (env.AUTH_MODE === 'cloudflare') {
      if (!env.CF_ACCESS_TEAM) ctx.addIssue({ code: 'custom', path: ['CF_ACCESS_TEAM'], message: 'Required when AUTH_MODE=cloudflare' });
      if (!env.CF_ACCESS_AUD) ctx.addIssue({ code: 'custom', path: ['CF_ACCESS_AUD'], message: 'Required when AUTH_MODE=cloudflare' });
      if (env.ALLOWED_EMAILS.length === 0)
        ctx.addIssue({ code: 'custom', path: ['ALLOWED_EMAILS'], message: 'List at least one email when AUTH_MODE=cloudflare' });
    }
  });

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
