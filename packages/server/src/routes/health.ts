import type { FastifyInstance } from 'fastify';
import { nowIso } from '../utils/dates.js';

export function registerHealthRoutes(app: FastifyInstance): void {
  app.get('/api/health', async () => {
    return {
      ok: true,
      service: 'bookisle',
      version: '1.0.0',
      timestamp: nowIso(),
    };
  });
}
