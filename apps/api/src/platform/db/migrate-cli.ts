/**
 * Deploy step for real PostgreSQL servers: `node dist/platform/db/migrate-cli.js`
 * (embedded PGlite databases migrate themselves on boot).
 */
import { loadEnv } from '../../config/env.js';
import { createDatabase } from './database.js';
import { migrate } from './migrate.js';

const env = loadEnv();
const db = await createDatabase(env.DATABASE_URL, 1);
try {
  await migrate(db, undefined, (m) => console.log(m));
  console.log('Migrations up to date.');
} finally {
  await db.close();
}
