import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { BookIsleMathError } from '@bookisle/core';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { loadConfig, type ConfigOverrides, type ServerConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { HttpError } from './errors.js';
import { createAuthGuards } from './middleware/auth.js';
import { registerAARoutes } from './routes/aa.js';
import { registerAiRoutes } from './routes/ai.js';
import { ALLOWED_ATTACHMENT_MIMES, registerAttachmentRoutes } from './routes/attachments.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerExportRoutes } from './routes/export.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerLedgerRoutes } from './routes/ledgers.js';
import { registerMetadataRoutes } from './routes/metadata.js';
import { registerRecurringRoutes } from './routes/recurring.js';
import { registerTemplateRoutes } from './routes/templates.js';
import { registerTransactionRoutes } from './routes/transactions.js';
import { bootstrapDefaultAdmin } from './services/adminBootstrap.js';
import { runAllDueRecurringRules } from './services/recurringService.js';
import { SSEHub } from './services/sseHub.js';

export interface BookIsleServer {
  app: FastifyInstance;
  db: DatabaseSync;
  config: ServerConfig;
  sseHub: SSEHub;
  close: () => Promise<void>;
}

export interface CreateAppOptions extends ConfigOverrides {
  logger?: boolean;
}

export async function createApp(options: CreateAppOptions = {}): Promise<BookIsleServer> {
  const config = loadConfig(options);
  const db = openDatabase(config.dbPath);
  const adminBootstrap = bootstrapDefaultAdmin(db, config);
  if (adminBootstrap.created && options.logger !== false) {
    console.log(`[BookIsle] Bootstrapped default admin account "${adminBootstrap.username}"`);
  }
  const sseHub = new SSEHub(config.sseHeartbeatMs);

  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 10 * 1024 * 1024, // 10MB (accommodates 5MB raw or base64 JSON attachment)
  });

  await app.register(cookie);
  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  // Register raw binary body parsers for allowed attachment MIME types
  for (const mimeType of Object.keys(ALLOWED_ATTACHMENT_MIMES)) {
    app.addContentTypeParser(mimeType, { parseAs: 'buffer' }, (_req, body, done) => {
      done(null, body);
    });
  }

  // Decorate request auth state
  app.decorateRequest('authUser', null);
  app.decorateRequest('authSessionId', null);
  app.decorateRequest('ledgerContext', null);

  const guards = createAuthGuards(db, config);

  app.addHook('onRequest', async (req) => {
    guards.resolveAuth(req);
  });

  // Centralized error formatting
  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      });
    }

    if (err instanceof BookIsleMathError) {
      return reply.status(400).send({
        error: {
          code: err.code,
          message: err.message,
        },
      });
    }

    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: err.issues[0]?.message ?? '请求参数校验失败',
          details: err.issues,
        },
      });
    }

    const fastifyErr = err as { statusCode?: number; code?: string; message?: string };
    if (fastifyErr?.code === 'FST_ERR_CTP_BODY_TOO_LARGE' || fastifyErr?.statusCode === 413) {
      return reply.status(413).send({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: '请求体或附件大小超过限制',
        },
      });
    }

    if (fastifyErr?.statusCode && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 500) {
      return reply.status(fastifyErr.statusCode).send({
        error: {
          code: fastifyErr.code ?? 'BAD_REQUEST',
          message: fastifyErr.message ?? '请求无效',
        },
      });
    }

    app.log.error(err);
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: '服务器内部错误',
      },
    });
  });

  // Register API routes
  registerHealthRoutes(app);
  registerAuthRoutes(app, db, config, sseHub, guards);
  registerAiRoutes(app, db, sseHub, guards);
  registerLedgerRoutes(app, db, config, sseHub, guards);
  registerMetadataRoutes(app, db, sseHub, guards);
  registerTransactionRoutes(app, db, sseHub, guards);
  registerAARoutes(app, db, sseHub, guards);
  registerAttachmentRoutes(app, db, config, guards);
  registerRecurringRoutes(app, db, sseHub, guards);
  registerTemplateRoutes(app, db, sseHub, guards);
  registerExportRoutes(app, db, guards);

  // Serve built frontend static files & SPA fallback when WEB_DIST_DIR/index.html is present
  const webIndexPath = path.join(config.webDistDir, 'index.html');
  const hasWebDist = fs.existsSync(webIndexPath);
  if (hasWebDist) {
    await app.register(fastifyStatic, {
      root: config.webDistDir,
      prefix: '/',
      wildcard: false,
    });
  }

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) {
      return reply.status(404).send({
        error: {
          code: 'NOT_FOUND',
          message: '接口不存在',
        },
      });
    }
    if (hasWebDist && req.method === 'GET') {
      return reply.type('text/html; charset=utf-8').send(fs.readFileSync(webIndexPath));
    }
    return reply.status(404).send({
      error: {
        code: 'NOT_FOUND',
        message: '页面不存在',
      },
    });
  });

  // Lightweight recurring scheduler
  let schedulerTimer: NodeJS.Timeout | null = null;
  if (config.enableRecurringScheduler) {
    runAllDueRecurringRules(db, sseHub);
    schedulerTimer = setInterval(() => {
      runAllDueRecurringRules(db, sseHub);
    }, config.recurringIntervalMs);
    schedulerTimer.unref();
  }

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    if (schedulerTimer) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
    sseHub.close();
    await app.close();
    db.close();
  };

  return {
    app,
    db,
    config,
    sseHub,
    close,
  };
}
