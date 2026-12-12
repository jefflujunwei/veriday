import path from 'node:path';
import { createServerApp } from './app.js';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? './data');
const AUTH_SECRET = process.env.AUTH_SECRET ?? '';
const ALLOW_INSECURE_LOCAL = process.env.ALLOW_INSECURE_LOCAL === 'true';
const MAX_BLOB_MB = Number(process.env.MAX_BLOB_MB ?? 20);

async function main() {
  if (!AUTH_SECRET && !ALLOW_INSECURE_LOCAL) {
    console.warn(
      '[daybook-server] WARNING: AUTH_SECRET is empty. Set AUTH_SECRET in .env (or ALLOW_INSECURE_LOCAL=true for local dev).',
    );
  }

  const { app, db, stopScheduler } = await createServerApp({
    dataDir: DATA_DIR,
    authSecret: AUTH_SECRET,
    allowInsecureLocal: ALLOW_INSECURE_LOCAL,
    maxBlobBytes: MAX_BLOB_MB * 1024 * 1024,
  });

  const shutdown = async () => {
    stopScheduler();
    await app.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: PORT, host: HOST });
  console.log(`[daybook-server] Listening on http://${HOST}:${PORT} (DATA_DIR=${DATA_DIR})`);
}

main().catch((err) => {
  console.error('[daybook-server] Fatal startup error:', err);
  process.exit(1);
});
