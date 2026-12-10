# Notes

Private notes and code snippets you can reach from work and from home.
One small app on your own VM, behind Cloudflare.

**Phase 1 (this version):** notes and snippets, folders, tags, full-text search
(titles, text and code), pin, Trash with 30-day restore, light/dark, desktop and
phone layouts, drafts kept on the device, and a warning when the same note was
changed on another device.

**Next phases:** Quick paste, Ctrl K palette, read-only share links, live
sessions, settings and export, then in-app logins (Google, GitHub, ...) and the
privacy work.

---

## Try it on your computer

Needs Node 22+ and pnpm (`corepack enable`).

```bash
pnpm install
pnpm dev                       # app on http://localhost:5173, API on :3000
node scripts/seed.mjs          # optional: the examples from the design
```

`pnpm dev` uses `AUTH_MODE=dev`: no login. That is fine on your own machine only.

Other commands:

```bash
pnpm test        # server tests
pnpm typecheck
pnpm build       # web/dist + server/dist
```

## Put it on your VM

You need: a VM with Docker, the domain in Cloudflare, and a free
Cloudflare Zero Trust account.

### 1. Cloudflare Tunnel (no open ports on the VM)

1. Zero Trust → **Networks → Tunnels → Create a tunnel** → Cloudflared. Name it `notes`.
2. Copy the **token** from the install command (the long string after `--token`).
3. **Public hostname**: `notes.theodosiou.me` (or any subdomain) →
   Service `HTTP`, URL `app:3000`.

### 2. Cloudflare Access (the login, for now)

1. Zero Trust → **Access → Applications → Add → Self-hosted**.
2. Domain: the same `notes.theodosiou.me`.
3. Policy: *Allow*, Include → *Emails* → your email.
4. Login methods: *One-time PIN* works out of the box. You can also add Google
   and GitHub under **Settings → Authentication**.
5. Open the application and copy the **Application Audience (AUD) Tag**.
6. Your team name is the part before `.cloudflareaccess.com`
   (Settings → Custom Pages, "Team domain").

### 3. Start it

```bash
git clone <this repo> notes && cd notes
cp .env.example .env
nano .env          # AUTH_MODE=cloudflare, ALLOWED_EMAILS, CF_ACCESS_TEAM, CF_ACCESS_AUD, TUNNEL_TOKEN
docker compose --profile tunnel up -d --build
docker compose ps  # app should say "healthy"
```

Open `https://notes.theodosiou.me`, sign in through Cloudflare, done.

The app double-checks every request: it only answers if Cloudflare's signed
token is valid **and** the email is in `ALLOWED_EMAILS`. Someone who finds
the VM's address still gets nothing.

### Update

```bash
git pull
docker compose --profile tunnel up -d --build
```

Database changes run on their own at start.

### Backups

Every night at 03:30 the app writes a copy of the database to
`/data/backups` inside the `notes-data` volume and keeps the last 14
(`BACKUP_KEEP`). To copy them off the VM:

```bash
docker compose cp app:/data/backups ./backups
```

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
- **Trash**: deleted items stay 30 days, then a nightly job removes them.
- **Security**: strict Content Security Policy (no outside scripts, fonts or
  styles are loaded), Markdown is sanitised, rate limits on the API.

### Ready for more login providers (phase 2)

The `user`, `account`, `session` and `verification` tables follow
[Better Auth](https://www.better-auth.com)'s schema. Each way of signing in is
one `account` row (`provider_id` = `cloudflare-access`, later `google`,
`github`, ...) pointing at the same `user`, linked by email. Adding Google or
GitHub login means turning on Better Auth's providers; existing notes stay
with the same user.
