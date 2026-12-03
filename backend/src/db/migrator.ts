import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DbPool } from './connection.js';
import { withTransaction } from './connection.js';

const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL('./migrations', import.meta.url));

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export interface MigrationOptions {
  migrationsDir?: string;
  excludeFiles?: string[];
  maxMigration?: string;
}

export async function runMigrations(
  pool: DbPool,
  options: MigrationOptions = {},
): Promise<MigrationResult> {
  const migrationsDir = options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  const excludeSet = new Set(options.excludeFiles ?? []);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const files = (await readdir(migrationsDir))
    .filter(
      (f) =>
        f.endsWith('.sql') &&
        !excludeSet.has(f) &&
        (!options.maxMigration || f <= options.maxMigration),
    )
    .sort();
  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const sql = await readFile(join(migrationsDir, file), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');

    const existing = await pool.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations WHERE version = $1',
      [file],
    );

    const existingRow = existing.rows[0];
    if (existingRow) {
      if (existingRow.checksum !== checksum) {
        throw new Error(
          `Migration checksum mismatch for ${file}: expected ${existingRow.checksum}, got ${checksum}`,
        );
      }
      skipped.push(file);
      continue;
    }

    await withTransaction(pool, async (tx) => {
      await tx.query(sql);
      await tx.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [
        file,
        checksum,
      ]);
    });
    applied.push(file);
  }

  return { applied, skipped };
}
