import EmbeddedPostgres from 'embedded-postgres';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = fileURLToPath(new URL('../../.pgdata', import.meta.url));

async function main(): Promise<void> {
  const pg = new EmbeddedPostgres({
    databaseDir: join(DATA_DIR),
    user: 'postgres',
    password: 'postgres',
    port: 5432,
    persistent: true,
    onLog: (msg) => {
      if (msg.includes('ready to accept connections')) {
        console.log('[dev-postgres] PostgreSQL listening on 127.0.0.1:5432');
      }
    },
  });

  await pg.initialise().catch(() => {
    // Already initialised in persistent directory
  });
  await pg.start();

  try {
    await pg.createDatabase('warehouse_ops');
    console.log('[dev-postgres] Created database warehouse_ops');
  } catch {
    console.log('[dev-postgres] Database warehouse_ops already exists');
  }

  console.log('[dev-postgres] Ready: postgresql://postgres:***@127.0.0.1:5432/warehouse_ops');

  const shutdown = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void main();
