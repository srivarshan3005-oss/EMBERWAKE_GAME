#!/usr/bin/env node
// EMBERWAKE cooperative server entry point. See server/README.md.
import { createEmberwakeServer, readOptionsFromEnv, SERVER_VERSION } from './lib/server.mjs';

const options = readOptionsFromEnv();
const app = createEmberwakeServer(options);
const port = await app.listen().catch((err) => {
  console.error(`[emberwake-server] could not listen on ${options.host}:${options.port}: ${err.message}`);
  process.exit(1);
});
const scheme = options.tlsCert && options.tlsKey ? 'wss' : 'ws';
console.log(`[emberwake-server] v${SERVER_VERSION} listening on ${scheme}://${options.host === '0.0.0.0' ? 'localhost' : options.host}:${port}/ws`);
console.log(`[emberwake-server] profile data: ${options.dataDir}`);
if (options.allowedOrigins.includes('*')) console.log('[emberwake-server] WARNING: wildcard browser origins are enabled.');
else console.log(`[emberwake-server] allowed browser origins: ${options.allowedOrigins.join(', ') || '(none; browser clients denied)'}`);

const shutdown = async () => { await app.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
