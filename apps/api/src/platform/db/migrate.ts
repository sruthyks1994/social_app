import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { sql } from 'drizzle-orm';

import { type Database, rows } from './database.js';

/** apps/api/db/migrations — same relative depth from src/ (tsx, vitest) and dist/ (nest build). */
export const MIGRATIONS_DIR = resolve(
  import.meta.dirname,
  '../../../db/migrations',
);

/**
 * Forward-only SQL migrations, applied in filename order. Each file runs once; applied files are
 * recorded in platform.schema_migrations. Write expand/contract-safe SQL (see architecture plan §12).
 */
export async function migrate(
  db: Database,
  dir = MIGRATIONS_DIR,
  log: (m: string) => void = () => {},
) {
  await db.execScript(`
    CREATE SCHEMA IF NOT EXISTS platform;
    CREATE TABLE IF NOT EXISTS platform.schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  const applied = new Set(
    (
      await rows<{ name: string }>(
        db,
        sql`SELECT name FROM platform.schema_migrations`,
      )
    ).map((r) => r.name),
  );
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const script = readFileSync(join(dir, file), 'utf8');
    await db.execScript(
      `BEGIN;\n${script}\nINSERT INTO platform.schema_migrations(name) VALUES ('${file.replace(/'/g, "''")}');\nCOMMIT;`,
    );
    log(`applied ${file}`);
  }
}
