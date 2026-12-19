import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase } from './db.js';
import { createApp } from './app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const PORT = Number(process.env.PORT || 3847);
const HOST = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
const dbPath = process.env.POCKETBOOK_DB_PATH || path.join(projectRoot, 'data', 'pocketbook.sqlite');

async function start() {
  const db = await initDatabase({ dbPath });
  const app = createApp(db, {
    staticDir: path.join(projectRoot, 'dist'),
  });

  if (process.env.RENDER && !db.isPersistentCloud && !process.env.POCKETBOOK_DISK_MOUNTED) {
    console.warn(
      '[Pocketbook WARNING] Running on Render without DATABASE_URL. Local SQLite files on free tier are wiped when Render sleeps! Set DATABASE_URL (Neon/Supabase/Render Postgres) for permanent storage.',
    );
  }

  app.listen(PORT, HOST, () => {
    console.log(`Pocketbook server running at http://${HOST}:${PORT}`);
    console.log(`Database engine: ${db.dbLocationLabel}`);
  });
}

start().catch((err) => {
  console.error('[Pocketbook fatal startup error]', err);
  process.exit(1);
});
