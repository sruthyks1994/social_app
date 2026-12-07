import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import type { SQL } from 'drizzle-orm';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import pg from 'pg';

/**
 * Thin data-access layer on top of Drizzle. Queries are written as parameterised `sql` templates
 * (PostGIS-heavy SQL reads better as SQL); every value goes through a bind parameter.
 */

export interface Executor {
  execute(query: SQL): Promise<{ rows: unknown[] }>;
}

export interface Database extends Executor {
  transaction<T>(fn: (tx: Executor) => Promise<T>): Promise<T>;
  /** Runs a multi-statement SQL script (migrations). */
  execScript(script: string): Promise<void>;
  close(): Promise<void>;
  readonly kind: 'postgres' | 'pglite';
}

export async function rows<T>(ex: Executor, query: SQL): Promise<T[]> {
  const res = await ex.execute(query);
  return res.rows as T[];
}

export async function one<T>(ex: Executor, query: SQL): Promise<T | undefined> {
  const res = await ex.execute(query);
  return res.rows[0] as T | undefined;
}

export async function createDatabase(
  url: string,
  poolMax = 10,
): Promise<Database> {
  if (url.startsWith('pglite://')) {
    const target = url.slice('pglite://'.length);
    let dataDir: string | undefined;
    if (target && target !== 'memory') {
      dataDir = resolve(target);
      mkdirSync(dataDir, { recursive: true });
    }
    const client = await PGlite.create({ dataDir, extensions: { postgis } });
    const db = drizzlePglite({ client });
    return {
      kind: 'pglite',
      execute: (q) => db.execute(q) as Promise<{ rows: unknown[] }>,
      transaction: (fn) =>
        db.transaction((tx) => fn(tx as unknown as Executor)),
      execScript: async (script) => {
        await client.exec(script);
      },
      close: () => client.close(),
    };
  }

  const pool = new pg.Pool({ connectionString: url, max: poolMax });
  const db = drizzlePg({ client: pool });
  return {
    kind: 'postgres',
    execute: (q) => db.execute(q) as Promise<{ rows: unknown[] }>,
    transaction: (fn) => db.transaction((tx) => fn(tx as unknown as Executor)),
    execScript: async (script) => {
      await pool.query(script);
    },
    close: () => pool.end(),
  };
}

export const DB = Symbol('DB');
