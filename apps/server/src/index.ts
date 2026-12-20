import path from 'node:path';
import type { AiProvider } from '@daybook/core';
import { createServerApp } from './app.js';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? './data');
const AUTH_SECRET = process.env.AUTH_SECRET ?? '';
const ALLOW_INSECURE_LOCAL = process.env.ALLOW_INSECURE_LOCAL === 'true';
const MAX_BLOB_MB = Number(process.env.MAX_BLOB_MB ?? 20);
const AI_PROVIDER: AiProvider = process.env.AI_PROVIDER === 'gemini' ? 'gemini' : 'openai_compat';
const AI_BASE_URL = process.env.AI_BASE_URL ?? '';
const AI_API_KEY = process.env.AI_API_KEY ?? '';
const AI_CHAT_MODEL = process.env.AI_CHAT_MODEL ?? '';
const AI_ASR_MODEL = process.env.AI_ASR_MODEL ?? '';
const GCAL_CLIENT_ID = process.env.GCAL_CLIENT_ID ?? '';
const GCAL_CLIENT_SECRET = process.env.GCAL_CLIENT_SECRET ?? '';
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL ?? '';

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
    ai: AI_API_KEY
      ? {
          provider: AI_PROVIDER,
          baseUrl: AI_BASE_URL,
          apiKey: AI_API_KEY,
          chatModel: AI_CHAT_MODEL,
          asrModel: AI_ASR_MODEL,
        }
      : undefined,
    gcal:
      GCAL_CLIENT_ID || GCAL_CLIENT_SECRET || PUBLIC_BASE_URL
        ? {
            clientId: GCAL_CLIENT_ID,
            clientSecret: GCAL_CLIENT_SECRET,
            publicBaseUrl: PUBLIC_BASE_URL,
          }
        : undefined,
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
