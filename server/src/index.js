import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { connectDatabase, disconnectDatabase } from './db.js';
import { seedDatabase } from './seed.js';
import { HomeEngine } from './engine.js';
import { attachMqttHandlers, createMqttClient } from './mqtt.js';
import { createApiRouter } from './routes.js';
import { HttpError } from './httpError.js';

async function main() {
  await connectDatabase();
  console.log(`[db] connected to ${config.mongoUri}`);
  await seedDatabase();

  const mqtt = createMqttClient();
  const engine = new HomeEngine(mqtt);
  attachMqttHandlers(mqtt, engine);
  await engine.start();
  await engine.startTimers();

  const app = express();
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: config.corsOrigins.length ? config.corsOrigins : true,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );
  app.use(express.json({ limit: '256kb' }));

  app.use('/api', createApiRouter({ engine, mqtt }));

  app.use((req, res) => {
    res.status(404).json({ ok: false, error: 'Introuvable' });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error instanceof HttpError ? error.status : error.status || 500;
    if (status >= 500) console.error('[api]', error);
    res.status(status).json({ ok: false, error: error.message || 'Erreur interne du serveur' });
  });

  const server = http.createServer(app);
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(
        `[api] port ${config.port} is already in use — stop the other API or change PORT in .env`,
      );
    } else {
      console.error('[api] server error:', error);
    }
    process.exit(1);
  });
  server.listen(config.port, () => {
    console.log(`[api] listening on http://127.0.0.1:${config.port}`);
  });

  const shutdown = async (signal) => {
    console.log(`\n[api] ${signal} received, shutting down`);
    engine.stopTimers();
    server.close();
    mqtt.end(true);
    await disconnectDatabase();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[api] fatal:', error);
  process.exit(1);
});
