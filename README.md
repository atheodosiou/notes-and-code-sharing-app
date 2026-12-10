# Notes

Private notes and code snippets you can reach from work and from home.
One small app on your own VM, behind Cloudflare.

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

**Next phase:** in-app logins (Google,
GitHub, ...) and the privacy work.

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
pnpm e2e         # build, then browser tests (Edge on Windows; PW_CHANNEL=chrome elsewhere)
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

### 4. Let guests open share links and live sessions

Share links and live invites must work without signing in, so these paths skip Cloudflare Access.
The app itself still demands a login for everything else under `/api/`.

1. Zero Trust → **Access → Applications → Add → Self-hosted**, e.g. `notes public`.
2. Add these paths on `notes.theodosiou.me` (if one application will not take
   them all, put the rest in a second one with the same policy):

   | Path | Why |
   | --- | --- |
   | `s/*` | the shared page |
   | `live/*` | the guest's page of a live session |
   | `api/public/*` | the one shared item, and the live connection (WebSocket) |
   | `assets/*` | the page's scripts, styles and fonts |
   | `theme-boot.js` | light or dark |
   | `favicon.svg` | the tab icon |

3. Policy: action **Bypass**, Include → **Everyone**.
4. Check it: share an item and open the link in a private window. You should see
   the item without a login. Then open `https://notes.theodosiou.me/` in the same
   window: it must still ask you to sign in.
5. For live sessions, also start one, open its invite link in a private window,
   ask to join and let yourself in.

`assets/*` is the app's own program code, with none of your data in it.
Set `SHARE_NAME` in `.env` if guests should see "Shared by <name>".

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

Next to the database is `share.key`, the secret behind share links. It is left
out of the backups on purpose, so a copied backup opens no links. If you restore
on a new VM without it, existing links keep working but can no longer be copied
from the app. To keep that too, copy `/data/share.key` somewhere safe, apart
from the backups.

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
- **Security**: strict Content Security Policy (no outside scripts, fonts or
  styles are loaded), Markdown is sanitised, rate limits on the API.

### Ready for more login providers (a later phase)

The `user`, `account`, `session` and `verification` tables follow
[Better Auth](https://www.better-auth.com)'s schema. Each way of signing in is
one `account` row (`provider_id` = `cloudflare-access`, later `google`,
`github`, ...) pointing at the same `user`, linked by email. Adding Google or
GitHub login means turning on Better Auth's providers; existing notes stay
with the same user.
