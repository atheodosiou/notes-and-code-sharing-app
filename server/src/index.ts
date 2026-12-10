import cron from 'node-cron';
import { buildApp } from './app.js';
import { backupDb } from './backup.js';
import { loadConfig } from './config.js';
import { openDb } from './db/client.js';
import { purgeUnverified } from './accounts.js';
import { purgeClips } from './services/clips.js';
import { purgeTrash } from './services/items.js';
import { purgeLive } from './services/live.js';

const config = loadConfig();
const db = openDb(config.DATABASE_PATH);
const app = await buildApp(db, config);

if (config.AUTH_MODE === 'dev' && config.NODE_ENV === 'production') {
  app.log.warn('AUTH_MODE=dev: there is no login. Only run it like this on a machine nobody else can reach.');
}

// Every night at 03:15: remove items that have been in Trash for 30 days.
const purge = () => {
  const stale = purgeUnverified(db);
  if (stale) app.log.info(`Removed ${stale} accounts that were never activated`);
  const n = purgeTrash(db);
  if (n > 0) app.log.info({ removed: n }, 'Emptied old items from Trash');
  const sessions = purgeLive(db);
  if (sessions > 0) app.log.info({ removed: sessions }, 'Removed idle live sessions');
};
cron.schedule('15 3 * * *', purge);
purge();

// Every 15 minutes: delete Quick paste clips that are past their time.
const purgeOldClips = () => {
  const n = purgeClips(db);
  if (n > 0) app.log.info({ removed: n }, 'Deleted old clips');
};
cron.schedule('*/15 * * * *', purgeOldClips);
purgeOldClips();

// Every night at 03:30: a copy of the database, keeping the last BACKUP_KEEP.
if (config.BACKUP_DIR) {
  cron.schedule('30 3 * * *', async () => {
    try {
      const file = await backupDb(db, config.BACKUP_DIR, config.BACKUP_KEEP);
      app.log.info({ file }, 'Database backed up');
    } catch (err) {
      app.log.error(err, 'Backup failed');
    }
  });
}

const shutdown = async () => {
  await app.close();
  db.$client.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: config.PORT, host: config.HOST });
