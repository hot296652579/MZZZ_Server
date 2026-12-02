import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dayKey, optionalUid, requireUid } from '../../common/auth.js';
import { getSql } from '../../db/client.js';
import { ensureSchema, isDbReady } from '../../db/migrate.js';

export async function complianceRoutes(app: FastifyInstance) {
  app.post('/compliance/privacy', async (req, reply) => {
    await ensureSchema();
    if (!isDbReady()) {
      return reply.code(503).send({ ok: false, message: '数据库未就绪' });
    }
    const uid = optionalUid(req);
    const body = z.object({
      privacy_agree_version: z.string().min(1),
      privacy_agree_time: z.number().int().positive(),
      device_id: z.string().min(1),
    }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '隐私同意字段不正确' });
    }
    const sql = getSql();
    await sql`
      insert into privacy_agrees (uid, device_id, version, agree_time)
      values (${uid}, ${body.data.device_id}, ${body.data.privacy_agree_version}, ${body.data.privacy_agree_time})
    `;
    return { ok: true };
  });

  app.put('/compliance/realname', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const body = z.object({
      realname_state: z.number().int().min(0).max(3),
      age_group: z.number().int().min(0).max(3),
      birth_month: z.string().regex(/^\d{4}-\d{2}$/),
      id_hash: z.string().min(8),
      verify_time: z.number().int().positive(),
    }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '实名结果不正确' });
    }
    if (body.data.id_hash.startsWith('test_')) {
      return reply.code(400).send({ ok: false, message: '测试实名不入库' });
    }
    const sql = getSql();
    const data = body.data;
    await sql`
      insert into realname_results (uid, realname_state, age_group, birth_month, id_hash, verify_time)
      values (${uid}, ${data.realname_state}, ${data.age_group}, ${data.birth_month}, ${data.id_hash}, ${data.verify_time})
      on conflict (uid) do update set
        realname_state = excluded.realname_state,
        age_group = excluded.age_group,
        birth_month = excluded.birth_month,
        id_hash = excluded.id_hash,
        verify_time = excluded.verify_time
    `;
    return { ok: true };
  });

  app.post('/compliance/anti', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const body = z.object({
      add_seconds: z.number().int().min(0).max(3600).optional(),
      reminded15: z.boolean().optional(),
      reminded5: z.boolean().optional(),
    }).safeParse(req.body ?? {});
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '防沉迷字段不正确' });
    }
    const day = dayKey();
    const add = body.data.add_seconds || 0;
    const sql = getSql();
    const rows = await sql<{ daily_play_seconds: number; reminded15: boolean; reminded5: boolean }[]>`
      insert into anti_daily (uid, day, daily_play_seconds, reminded15, reminded5)
      values (${uid}, ${day}, ${add}, ${Boolean(body.data.reminded15)}, ${Boolean(body.data.reminded5)})
      on conflict (uid, day) do update set
        daily_play_seconds = anti_daily.daily_play_seconds + ${add},
        reminded15 = anti_daily.reminded15 or ${Boolean(body.data.reminded15)},
        reminded5 = anti_daily.reminded5 or ${Boolean(body.data.reminded5)}
      returning daily_play_seconds, reminded15, reminded5
    `;
    return { ok: true, anti: { day, ...rows[0] } };
  });
}
