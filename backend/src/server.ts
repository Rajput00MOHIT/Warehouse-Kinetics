import { loadConfig } from './config/env.js';
import { buildApp } from './app.js';

async function start(): Promise<void> {
  const config = loadConfig();
  const app = await buildApp({ config });

  try {
    await app.listen({ port: config.API_PORT, host: config.API_HOST });
  } catch (err) {
    app.log.error(err, 'Failed to start API server');
    process.exit(1);
  }
}

void start();
