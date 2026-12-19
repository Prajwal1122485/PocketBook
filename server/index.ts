import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase } from './db.js';
import { createApp } from './app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const PORT = Number(process.env.PORT || 3847);
const dbPath = process.env.POCKETBOOK_DB_PATH || path.join(projectRoot, 'data', 'pocketbook.sqlite');
const db = initDatabase(dbPath);
const app = createApp(db, {
  staticDir: path.join(projectRoot, 'dist'),
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Pocketbook server running at http://localhost:${PORT}`);
  console.log(`Database stored at ${dbPath}`);
});
