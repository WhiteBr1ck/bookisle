import { createApp } from './app.js';

async function main() {
  const server = await createApp({
    logger: process.env.NODE_ENV !== 'test',
  });

  const shutdown = async (signal: string) => {
    server.app.log.info(`Received ${signal}, shutting down BookIsle server...`);
    try {
      await server.close();
    } finally {
      process.exit(0);
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  await server.app.listen({
    host: server.config.host,
    port: server.config.port,
  });

  console.log(
    `[BookIsle] Server listening on http://${server.config.host}:${server.config.port} (DATA_DIR=${server.config.dataDir})`
  );
}

main().catch((err) => {
  console.error('[BookIsle] Fatal startup error:', err);
  process.exit(1);
});
