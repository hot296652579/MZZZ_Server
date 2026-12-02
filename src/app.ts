import cors from '@fastify/cors';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { config } from './config.js';
import { authRoutes } from './modules/auth/routes.js';
import { complianceRoutes } from './modules/compliance/routes.js';
import { playerRoutes } from './modules/player/routes.js';
import { rechargeRoutes } from './modules/recharge/routes.js';
import { shopRoutes } from './modules/shop/routes.js';

const SEND = '\x1b[1;34m';
const BACK = '\x1b[1;32m';
const RESET = '\x1b[0m';

type LoggedRequest = FastifyRequest & { netId?: number };

function apiOf(url: string): string {
  const index = url.indexOf('?');
  return index >= 0 ? url.slice(0, index) : url;
}

function requestParams(req: FastifyRequest): string {
  const payload: { query?: unknown; body?: unknown } = {};
  const query = req.query as Record<string, unknown>;
  if (query && Object.keys(query).length > 0) {
    payload.query = query;
  }
  if (req.body !== undefined) {
    payload.body = req.body;
  }
  return JSON.stringify(payload);
}

function skipLog(req: FastifyRequest): boolean {
  return req.method === 'OPTIONS' || apiOf(req.url) === '/health';
}

export function buildApp() {
  const app = Fastify({ logger: true });
  let reqSeq = 0;

  app.register(cors, {
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
  });

  app.addHook('preHandler', async (req: LoggedRequest) => {
    if (skipLog(req)) {
      return;
    }
    req.netId = ++reqSeq;
    const line = `[NET] #${req.netId} 收到 ${req.method} ${apiOf(req.url)} ${requestParams(req)}`;
    console.log(`${SEND}${line}${RESET}`);
  });

  app.addHook('onSend', async (req: LoggedRequest, reply: FastifyReply, payload) => {
    if (skipLog(req) || !req.netId) {
      return payload;
    }
    const body = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
    const line = `[NET] #${req.netId} 返回 ${req.method} ${apiOf(req.url)} ${reply.statusCode} ${body}`;
    console.log(`${BACK}${line}${RESET}`);
    return payload;
  });

  app.get('/health', async () => {
    return { ok: true, service: 'operation-mazi-server' };
  });

  app.register(authRoutes);
  app.register(playerRoutes);
  app.register(shopRoutes);
  app.register(rechargeRoutes);
  app.register(complianceRoutes);

  return app;
}
