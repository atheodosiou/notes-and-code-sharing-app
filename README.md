# Byteferry

Private notes and code snippets you can reach from work and from home.
One small app on your own VM, behind nginx. Anyone can create an account and
sees only their own things.

**What it does:** notes and snippets, folders, tags, full-text search (titles,
text and code), pin, Trash with 30-day restore, light/dark, desktop and phone
layouts, drafts kept on the device, and a warning when the same note was changed
on another device. Plus:

- **Quick paste**: a clipboard between your devices. Clips are deleted after 24
  hours unless you save them as an item.
- **Ctrl K** (Cmd K on a Mac): search from anywhere. Enter copies a snippet,
  Ctrl Enter opens it.
- **Share links**: one item, read-only, no sign-in, for 1 hour, 1 day, 7 days,
  for good, or until it is first opened.
- **Live sessions**: edit one piece of code together. Guests open a link, type
  their name and wait until you let them in. They can edit or only watch. Save
  the result as a new snippet or back into the original.

- **Settings**: theme, text size, editor defaults, and how long share links,
  clips and Trash last. Kept per user, the same on every device.
- **Export and import**: everything as a Markdown `.zip` or as JSON; import
  that JSON or any `.md` files.

- **Accounts**: sign up with name, email and password (activated by an emailed
  link) or with GitHub; reset a forgotten password; sign out everywhere; delete
  the account with everything in it. 100 MB of text per account.

**Later:** more providers (Google, ...), two-step sign-in and encryption.

---

## Try it on your computer

Needs Node 22+ and pnpm (`corepack enable`).

```bash
pnpm install
pnpm dev                       # app on http://localhost:5173, API on :3000
# optional, after you made an account: the examples from the design
node scripts/seed.mjs http://localhost:3000 you@example.com 'your password'
```

Open http://localhost:5173/register. The activation link is printed in the
terminal, in place of an email. To send real emails or use GitHub locally, put
the values in a `.env` file at the top of the project (see `.env.example`,
with `APP_URL=http://localhost:5173`).

`AUTH_MODE=dev` turns the login off. Only on your own machine.

Other commands:

```bash
pnpm test        # server tests
pnpm e2e         # build, then browser tests (Edge on Windows; PW_CHANNEL=chrome elsewhere)
pnpm typecheck
pnpm build       # web/dist + server/dist
```

## Put it on your VM

You need: a VM with Docker and nginx, a (sub)domain pointing at it, and a free
[Resend](https://resend.com) account.

1. **Resend**: add your domain and the DNS records it shows, then make an API key.
2. **GitHub** (optional): make an OAuth App, see `.env.example`.
3. **Start the app**:

   ```bash
   git clone <this repo> notes && cd notes
   cp .env.example .env
   nano .env      # APP_URL, RESEND_API_KEY, MAIL_FROM
   docker compose up -d --build
   docker compose ps   # app should say "healthy"
   ```

4. **nginx**: copy `deploy/nginx.conf`, change the name, get a certificate
   (`certbot --nginx -d byteferry.theodosiou.me`) and reload.
5. Open your address and create your account.

`deploy/nginx.conf` is set up for a name behind Cloudflare's proxy (it reads
each visitor's address from Cloudflare). Without the proxy, drop those lines.

**Before telling others about it:** Resend's free plan sends 100 emails a day,
and a bot signing up could use them all. Rate limits slow this down; a check
such as Cloudflare Turnstile would be the next step. You, as the owner of the
server, can read everything in the database: there is no encryption between
users and you yet.

### Update

```bash
git pull
docker compose up -d --build
```

Database changes run on their own at start.

### Backups

Every night at 03:30 the app writes a copy of the database to
`/data/backups` inside the `notes-data` volume and keeps the last 14
(`BACKUP_KEEP`). To copy them off the VM:

```bash
docker compose cp app:/data/backups ./backups
```

Next to the database are two secrets, left out of the backups on purpose:
`share.key` (share links) and `auth.secret` (session cookies). Without
`share.key`, existing links keep working but can no longer be copied from the
app. Without `auth.secret`, everybody signs in again.

Restore: stop the app, copy a backup over `/data/notes.db`, start it again.

## How it is built

```
web/      React + Vite. CodeMirror 6 editor, TanStack Query, Radix UI, Lucide icons.
server/   Fastify + SQLite (better-sqlite3, Drizzle). FTS5 search. Serves web/dist.
shared/   Types and validation (zod) used by both.
```

- **Search**: SQLite FTS5 over title, text, code and tags. `dock` finds `docker`.
- **Two devices**: every save sends the version it started from. If the note
  changed in between, the server answers 409 and the app offers *Keep mine*,
  *Keep the other* or *Compare*. Each edit records the device name
  (rename it in the sidebar footer, e.g. "Work laptop").
- **Drafts**: while you type, the editor keeps a draft in the browser. Closing
  the tab or losing the network loses nothing.
- **Trash**: deleted items stay 30 days (7 or 90 in Settings), then a nightly
  job removes them.
- **Export**: holds folders and items. Trash, clips, share links and live
  sessions are left out. It is not a replacement for the database backups.
  Import only adds: importing the same file twice gives two copies of each item.
  A `.zip` cannot be imported as it is; unpack it and choose the `.md` files
  (folders are only restored from JSON).
- **Share links**: the address holds a 32-character token made from the link's id
  and `share.key`. The database stores only its SHA-256 hash. The public API
  returns the title, text, code, tags, dates and your display name, nothing else,
  and allows 30 requests a minute per visitor. Tokens are left out of the log.
  Trashing an item stops its links for good.
- **Live sessions**: [Yjs](https://yjs.dev) over a WebSocket (Hocuspocus). The
  text is stored in the database while the session lives; ending it deletes it,
  and so does a week without changes. Who was let in is kept in memory only, so
  after a restart guests ask to join again. The invite address holds a random id,
  and nothing is sent to a guest before you approve them.
- **Security**: strict Content Security Policy (no outside scripts, fonts,
  styles or images are loaded), Markdown is sanitised, rate limits on the API.
- **Accounts**: [Better Auth](https://www.better-auth.com). Passwords are stored
  hashed. A GitHub login and a password login with the same address are one
  account only when that address was confirmed. GitHub's picture is copied into
  the database; everyone else gets their initials. Sign-ups never activated are
  removed after a week.
