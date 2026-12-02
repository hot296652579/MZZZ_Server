import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { bindDevice, DELETE_COOLING, hashToken, issueSession, makeToken, requireUid, signAccess, dayKey } from '../../common/auth.js';
import { getSql } from '../../db/client.js';
import { ensureSchema, isDbReady } from '../../db/migrate.js';
import { findUser, findUserByPhone, settleDelete, toProfile } from '../player/profile.js';
import { findTestAccount, TEST_CODE } from './testAccounts.js';

const CODE_COOLDOWN = 30 * 1000;
const CODE_VALID = 5 * 60 * 1000;
const CODE_DAY_LIMIT = 10;
const CODE_SEND_LIMIT = 5;

const phoneSchema = z.string().regex(/^1\d{10}$/);

function dbDown(reply: { code: (n: number) => { send: (b: unknown) => unknown } }) {
  return reply.code(503).send({ ok: false, message: '数据库未就绪' });
}

export async function authRoutes(app: FastifyInstance) {
  app.post('/auth/code', async (req, reply) => {
    await ensureSchema();
    if (!isDbReady()) {
      return dbDown(reply);
    }
    const body = z.object({ phone: phoneSchema }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '请输入 11 位手机号' });
    }
    const phone = body.data.phone;
    const test = findTestAccount(phone);
    if (test) {
      return { ok: true, message: `测试账号 ${test.name}，验证码 ${TEST_CODE}`, code: TEST_CODE };
    }

    const sql = getSql();
    const now = Date.now();
    const day = dayKey();
    const rows = await sql<{ code: string; sent_at: string; expire_at: string; day: string; day_count: number; send_count: number }[]>`
      select * from sms_codes where phone = ${phone} limit 1
    `;
    const sms = rows[0] && rows[0].day === day ? rows[0] : null;
    const sentAt = sms ? Number(sms.sent_at) : 0;
    if (sms && now - sentAt < CODE_COOLDOWN) {
      const left = Math.ceil((CODE_COOLDOWN - (now - sentAt)) / 1000);
      return reply.code(400).send({ ok: false, message: `请 ${left} 秒后再获取` });
    }
    const dayCount = sms?.day_count || 0;
    const sendCount = sms?.send_count || 0;
    if (dayCount >= CODE_DAY_LIMIT) {
      return reply.code(400).send({ ok: false, message: '今日验证码次数已用完' });
    }
    if (sendCount >= CODE_SEND_LIMIT) {
      return reply.code(400).send({ ok: false, message: '验证码发送次数已达上限' });
    }
    const code = TEST_CODE;
    await sql`
      insert into sms_codes (phone, code, sent_at, expire_at, day, day_count, send_count)
      values (${phone}, ${code}, ${now}, ${now + CODE_VALID}, ${day}, ${dayCount + 1}, ${sendCount + 1})
      on conflict (phone) do update set
        code = excluded.code,
        sent_at = excluded.sent_at,
        expire_at = excluded.expire_at,
        day = excluded.day,
        day_count = excluded.day_count,
        send_count = excluded.send_count
    `;
    return { ok: true, message: '验证码已发送', code };
  });

  app.post('/auth/login/phone', async (req, reply) => {
    await ensureSchema();
    if (!isDbReady()) {
      return dbDown(reply);
    }
    const body = z.object({
      phone: phoneSchema,
      code: z.string().min(4).max(8),
      device_id: z.string().optional(),
    }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '手机号或验证码不正确' });
    }
    const { phone, code, device_id } = body.data;
    const test = findTestAccount(phone);
    if (test) {
      if (code !== TEST_CODE) {
        return reply.code(400).send({ ok: false, message: `测试账号验证码为 ${TEST_CODE}` });
      }
    } else {
      const sql = getSql();
      const rows = await sql<{ code: string; expire_at: string }[]>`
        select code, expire_at from sms_codes where phone = ${phone} limit 1
      `;
      const sms = rows[0];
      if (!sms || sms.code !== code || Date.now() > Number(sms.expire_at)) {
        return reply.code(400).send({ ok: false, message: '验证码错误或已过期' });
      }
      await sql`update sms_codes set code = '', send_count = 0 where phone = ${phone}`;
    }

    let user = await findUserByPhone(phone);
    const created = !user;
    if (!user) {
      const uid = `u_${Date.now().toString(36)}${makeToken().slice(0, 4)}`;
      const sql = getSql();
      await sql`
        insert into users (uid, account_type, phone, avatar_id)
        values (${uid}, 1, ${phone}, '01')
      `;
      user = await findUser(uid);
    }
    if (!user) {
      return reply.code(500).send({ ok: false, message: '创建账号失败' });
    }
    const settled = await settleDelete(user);
    if (settled.blocked) {
      return reply.code(403).send({ ok: false, message: settled.blocked });
    }
    const sql = getSql();
    const devices = bindDevice(user.device_ids, device_id || '');
    await sql`update users set device_ids = ${sql.json(devices)} where uid = ${user.uid}`;
    const session = await issueSession(user.uid);
    const fresh = await findUser(user.uid);
    return {
      ok: true,
      message: settled.restored ? '账号已恢复' : created ? '注册并登录成功' : '登录成功',
      session,
      profile: fresh ? await toProfile(fresh) : null,
    };
  });

  app.post('/auth/login/guest', async (req, reply) => {
    await ensureSchema();
    if (!isDbReady()) {
      return dbDown(reply);
    }
    const body = z.object({
      device_id: z.string().optional(),
      guest_uid: z.string().optional(),
    }).safeParse(req.body ?? {});
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '参数不正确' });
    }
    let user = body.data.guest_uid ? await findUser(body.data.guest_uid) : null;
    if (user && user.account_type !== 0) {
      user = null;
    }
    const created = !user;
    if (!user) {
      const uid = `g_${Date.now().toString(36)}${makeToken().slice(0, 4)}`;
      const sql = getSql();
      await sql`
        insert into users (uid, account_type, avatar_id)
        values (${uid}, 0, '01')
      `;
      user = await findUser(uid);
    }
    if (!user) {
      return reply.code(500).send({ ok: false, message: '创建游客失败' });
    }
    const settled = await settleDelete(user);
    if (settled.blocked) {
      return reply.code(403).send({ ok: false, message: settled.blocked });
    }
    const sql = getSql();
    const devices = bindDevice(user.device_ids, body.data.device_id || '');
    await sql`update users set device_ids = ${sql.json(devices)} where uid = ${user.uid}`;
    const session = await issueSession(user.uid);
    const fresh = await findUser(user.uid);
    return {
      ok: true,
      message: settled.restored ? '账号已恢复' : '已以游客进入',
      session,
      profile: fresh ? await toProfile(fresh) : null,
    };
  });

  app.post('/auth/refresh', async (req, reply) => {
    await ensureSchema();
    if (!isDbReady()) {
      return dbDown(reply);
    }
    const body = z.object({ refresh_token: z.string().min(16) }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '缺少 refresh_token' });
    }
    const sql = getSql();
    const tokenHash = hashToken(body.data.refresh_token);
    const rows = await sql<{ uid: string; expire_at: string; revoked: boolean }[]>`
      select uid, expire_at, revoked from refresh_tokens where token_hash = ${tokenHash} limit 1
    `;
    const saved = rows[0];
    if (!saved || saved.revoked || Date.now() > Number(saved.expire_at)) {
      return reply.code(401).send({ ok: false, message: '登录已失效，请重新登录' });
    }
    const user = await findUser(saved.uid);
    if (!user || user.deleting_state !== 0) {
      return reply.code(401).send({ ok: false, message: '登录已失效，请重新登录' });
    }
    const access = signAccess(user.uid);
    return {
      ok: true,
      session: {
        uid: user.uid,
        ...access,
        refresh_token: body.data.refresh_token,
        refresh_expire: Number(saved.expire_at),
      },
      profile: await toProfile(user),
    };
  });

  app.post('/auth/logout', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const body = z.object({ refresh_token: z.string().optional() }).safeParse(req.body ?? {});
    const sql = getSql();
    if (body.success && body.data.refresh_token) {
      await sql`update refresh_tokens set revoked = true where token_hash = ${hashToken(body.data.refresh_token)}`;
    } else {
      await sql`update refresh_tokens set revoked = true where uid = ${uid} and revoked = false`;
    }
    return { ok: true, message: '已退出登录' };
  });

  app.post('/auth/delete', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const user = await findUser(uid);
    if (!user || user.deleting_state === 2) {
      return reply.code(400).send({ ok: false, message: '账号已注销' });
    }
    const deadline = Date.now() + DELETE_COOLING;
    const sql = getSql();
    await sql`update users set deleting_state = 1, delete_deadline = ${deadline} where uid = ${uid}`;
    await sql`update refresh_tokens set revoked = true where uid = ${uid}`;
    return { ok: true, message: '已进入 7 天注销冷静期', delete_deadline: deadline };
  });
}
