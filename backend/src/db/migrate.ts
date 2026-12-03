import { loadConfig } from '../config/env.js';
import { createPool } from './connection.js';
import { runMigrations } from './migrator.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config);

  if (!pool) {
    console.error('DATABASE_URL is required to run migrations.');
    process.exit(1);
  }

  try {
    const result = await runMigrations(pool);
    console.log('Migrations complete:', JSON.stringify(result));
  } finally {
    await pool.end();
  }
}

void main();
