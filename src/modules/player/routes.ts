import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dayKey, requireUid } from '../../common/auth.js';
import { getSql } from '../../db/client.js';
import { findUser, toProfile, type LevelRecord, type UserRow } from './profile.js';

const hintSchema = z.record(z.string(), z.object({
  freeUsed: z.number().int().nonnegative(),
  unlocked: z.number().int().nonnegative(),
}));

const recordSchema = z.object({
  levels: z.record(z.string(), z.object({
    cleared: z.boolean(),
    stars: z.number().int().min(0).max(3),
    firstPaid: z.boolean(),
    starPaid: z.boolean(),
  })),
  chapters: z.record(z.string(), z.boolean()),
  signDay: z.string(),
});

const progressSchema = z.record(z.string(), z.unknown());

function mergeRecord(prev: LevelRecord, next: LevelRecord): LevelRecord {
  const levels = { ...prev.levels };
  for (const [key, row] of Object.entries(next.levels || {})) {
    const old = levels[key];
    levels[key] = {
      cleared: Boolean(old?.cleared || row.cleared),
      stars: Math.max(old?.stars || 0, row.stars || 0),
      firstPaid: Boolean(old?.firstPaid || row.firstPaid),
      starPaid: Boolean(old?.starPaid || row.starPaid),
    };
  }
  return {
    levels,
    chapters: { ...prev.chapters, ...(next.chapters || {}) },
    signDay: next.signDay || prev.signDay || '',
  };
}

function mergeHints(user: UserRow, next: UserRow['hint_levels']) {
  const hints = { ...user.hint_levels };
  for (const [level, row] of Object.entries(next)) {
    const old = hints[level];
    hints[level] = {
      freeUsed: Math.max(old?.freeUsed || 0, row.freeUsed || 0),
      unlocked: Math.max(old?.unlocked || 0, row.unlocked || 0),
    };
  }
  return hints;
}

export async function playerRoutes(app: FastifyInstance) {
  app.get('/player/profile', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const user = await findUser(uid);
    if (!user) {
      return reply.code(404).send({ ok: false, message: '账号不存在' });
    }
    return { ok: true, profile: await toProfile(user) };
  });

  app.put('/player/profile', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const body = z.object({
      level: z.number().int().min(1).max(30).optional(),
      avatar_id: z.string().regex(/^(0[1-8])$/).optional(),
      handbook_unlocked: z.array(z.string()).optional(),
      hint_levels: hintSchema.optional(),
      level_record: recordSchema.optional(),
      level_progress: progressSchema.optional(),
    }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '档案字段不正确' });
    }
    const user = await findUser(uid);
    if (!user) {
      return reply.code(404).send({ ok: false, message: '账号不存在' });
    }
    const data = body.data;
    const level = Math.max(user.level, data.level || user.level);
    const avatar = data.avatar_id || user.avatar_id;
    const handbook = Array.from(new Set([...(user.handbook_unlocked || []), ...(data.handbook_unlocked || [])]));
    const hints = data.hint_levels ? mergeHints(user, data.hint_levels) : user.hint_levels;
    const record = data.level_record ? mergeRecord(user.level_record, data.level_record) : user.level_record;
    const progress = data.level_progress ? { ...user.level_progress, ...data.level_progress } : user.level_progress;
    const sql = getSql();
    await sql`
      update users set
        level = ${level},
        avatar_id = ${avatar},
        handbook_unlocked = ${sql.json(handbook)},
        hint_levels = ${sql.json(hints)},
        level_record = ${sql.json(record)},
        level_progress = ${sql.json(progress)}
      where uid = ${uid}
    `;
    const fresh = await findUser(uid);
    return { ok: true, profile: fresh ? await toProfile(fresh) : null };
  });

  app.put('/player/progress/:level', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const params = z.object({ level: z.coerce.number().int().min(1).max(30) }).safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ ok: false, message: '关卡号不正确' });
    }
    const save = z.record(z.string(), z.unknown()).safeParse(req.body);
    if (!save.success) {
      return reply.code(400).send({ ok: false, message: '断点数据不正确' });
    }
    const user = await findUser(uid);
    if (!user) {
      return reply.code(404).send({ ok: false, message: '账号不存在' });
    }
    const key = String(params.data.level);
    const progress = { ...user.level_progress, [key]: { ...save.data, level: params.data.level } };
    const sql = getSql();
    await sql`update users set level_progress = ${sql.json(progress)} where uid = ${uid}`;
    return { ok: true };
  });

  app.delete('/player/progress/:level', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const params = z.object({ level: z.coerce.number().int().min(1).max(30) }).safeParse(req.params);
    if (!params.success) {
      return reply.code(400).send({ ok: false, message: '关卡号不正确' });
    }
    const user = await findUser(uid);
    if (!user) {
      return reply.code(404).send({ ok: false, message: '账号不存在' });
    }
    const progress = { ...user.level_progress };
    delete progress[String(params.data.level)];
    const sql = getSql();
    await sql`update users set level_progress = ${sql.json(progress)} where uid = ${uid}`;
    return { ok: true };
  });

  /**
   * 展开下一条提示。免费次数每关最多 1 次，超出的步数扣提示卡。
   * 进度和剩余提示卡在同一次事务里写入。
   */
  app.post('/player/hint', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const body = z.object({
      level: z.number().int().min(1).max(30),
      free_used: z.number().int().min(0).max(1),
      unlocked: z.number().int().min(1).max(30),
    }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '提示参数不正确' });
    }
    const sql = getSql();
    const today = dayKey();
    const result = await sql.begin(async (tx) => {
      const rows = await tx<{
        hint_levels: UserRow['hint_levels'];
        shop_owned: Record<string, number>;
        shop_daily: Record<string, number>;
        shop_day: string;
      }[]>`
        select hint_levels, shop_owned, shop_daily, shop_day
        from users where uid = ${uid} for update
      `;
      const user = rows[0];
      if (!user) {
        return { status: 404, message: '账号不存在' };
      }
      const hints = { ...(user.hint_levels || {}) };
      const key = String(body.data.level);
      const old = hints[key];
      const oldUnlocked = old?.unlocked || 1;
      const oldFree = old?.freeUsed || 0;
      const nextUnlocked = Math.max(oldUnlocked, body.data.unlocked);
      const nextFree = Math.min(1, Math.max(oldFree, body.data.free_used));
      const steps = nextUnlocked - oldUnlocked;
      const freeGain = nextFree - oldFree;
      const cardsNeeded = Math.max(0, steps - freeGain);
      const owned = { ...(user.shop_owned || {}) };
      const have = owned.hint_card || 0;
      if (have < cardsNeeded) {
        return { status: 400, message: '提示卡不足' };
      }
      if (cardsNeeded > 0) {
        owned.hint_card = have - cardsNeeded;
      }
      hints[key] = { freeUsed: nextFree, unlocked: nextUnlocked };
      await tx`
        update users set
          hint_levels = ${tx.json(hints)},
          shop_owned = ${tx.json(owned)}
        where uid = ${uid}
      `;
      const sameDay = user.shop_day === today;
      return {
        status: 200,
        message: '',
        hint_levels: hints,
        shop: {
          owned,
          dailyBought: sameDay ? (user.shop_daily || {}) : {},
          day: sameDay ? user.shop_day : today,
        },
      };
    });
    if (result.status !== 200) {
      return reply.code(result.status).send({ ok: false, message: result.message });
    }
    return {
      ok: true,
      hint_levels: result.hint_levels,
      shop: result.shop,
    };
  });

  /** 首通 / 三星 / 章节 / 签到发奖。金额由服务端计算，同一奖励只发一次。 */
  app.post('/player/reward', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const body = z.object({
      kind: z.enum(['first_clear', 'three_star', 'chapter', 'sign_in']),
      level: z.number().int().min(1).max(30).optional(),
      stars: z.number().int().min(1).max(3).optional(),
    }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '奖励参数不正确' });
    }
    const user = await findUser(uid);
    if (!user) {
      return reply.code(404).send({ ok: false, message: '账号不存在' });
    }
    const record = user.level_record;
    let gain = 0;
    const level = body.data.level;
    const stars = body.data.stars;
    if (body.data.kind === 'sign_in') {
      const today = dayKey();
      if (record.signDay !== today) {
        record.signDay = today;
        gain = 20;
      }
    } else {
      if (!level) {
        return reply.code(400).send({ ok: false, message: '缺少关卡号' });
      }
      const key = String(level);
      const row = record.levels[key] || { cleared: false, stars: 0, firstPaid: false, starPaid: false };
      if (body.data.kind === 'first_clear') {
        row.cleared = true;
        row.stars = Math.max(row.stars, stars || 1);
        if (!row.firstPaid) {
          row.firstPaid = true;
          gain = level <= 10 ? 30 : level <= 20 ? 40 : 50;
        }
        record.levels[key] = row;
      } else if (body.data.kind === 'three_star') {
        if (!row.starPaid) {
          row.stars = Math.max(row.stars, 3);
          row.starPaid = true;
          gain = 20;
          record.levels[key] = row;
        }
      } else if (level % 10 === 0 && !record.chapters[key]) {
        record.chapters[key] = true;
        gain = 100;
      }
    }
    const gold = user.gold + gain;
    const nextLevel = level ? Math.max(user.level, Math.min(30, level + 1)) : user.level;
    const sql = getSql();
    await sql`
      update users set gold = ${gold}, level = ${nextLevel}, level_record = ${sql.json(record)} where uid = ${uid}
    `;
    return { ok: true, gold, gain, level: nextLevel, level_record: record };
  });
}
