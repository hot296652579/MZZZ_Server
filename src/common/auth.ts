import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { getSql } from '../db/client.js';
import { ensureSchema, isDbReady } from '../db/migrate.js';

export const ACCESS_MS = 2 * 60 * 60 * 1000;
export const REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
export const DELETE_COOLING = 7 * 24 * 60 * 60 * 1000;

export function dayKey(now = new Date()): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function makeToken(): string {
  return randomBytes(24).toString('hex');
}

export function signAccess(uid: string): { access_token: string; access_expire: number } {
  const access_expire = Date.now() + ACCESS_MS;
  const access_token = jwt.sign({ uid }, config.jwtAccessSecret, { expiresIn: ACCESS_MS / 1000 });
  return { access_token, access_expire };
}

export async function issueSession(uid: string) {
  const access = signAccess(uid);
  const refresh_token = makeToken();
  const refresh_expire = Date.now() + REFRESH_MS;
  const sql = getSql();
  await sql`
    insert into refresh_tokens (token_hash, uid, expire_at, revoked)
    values (${hashToken(refresh_token)}, ${uid}, ${refresh_expire}, false)
  `;
  return {
    uid,
    ...access,
    refresh_token,
    refresh_expire,
  };
}

/** 没有登录态时返回 null，不拦截请求。隐私同意发生在登录之前。 */
export function optionalUid(req: FastifyRequest): string | null {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    return null;
  }
  try {
    const payload = jwt.verify(token, config.jwtAccessSecret) as { uid?: string };
    return payload.uid || null;
  } catch {
    return null;
  }
}

export async function requireUid(req: FastifyRequest, reply: FastifyReply): Promise<string | null> {
  await ensureSchema();
  if (!isDbReady()) {
    reply.code(503).send({ ok: false, message: '数据库未就绪' });
    return null;
  }
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    reply.code(401).send({ ok: false, message: '未登录' });
    return null;
  }
  try {
    const payload = jwt.verify(token, config.jwtAccessSecret) as { uid?: string };
    if (!payload.uid) {
      throw new Error('missing uid');
    }
    return payload.uid;
  } catch {
    reply.code(401).send({ ok: false, message: '登录已过期' });
    return null;
  }
}

export function bindDevice(current: string[], deviceId: string): string[] {
  if (!deviceId) {
    return current.slice(-2);
  }
  const next = current.filter((id) => id !== deviceId);
  next.push(deviceId);
  return next.slice(-2);
}
