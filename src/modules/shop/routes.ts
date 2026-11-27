import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dayKey, requireUid } from '../../common/auth.js';
import { getSql } from '../../db/client.js';
import { findUser } from '../player/profile.js';
import { findGoods, SHOP_GOODS } from './goods.js';

export async function shopRoutes(app: FastifyInstance) {
  app.get('/shop/goods', async () => {
    return { ok: true, goods: SHOP_GOODS };
  });

  app.post('/shop/exchange', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const body = z.object({ goods_id: z.string() }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '缺少商品' });
    }
    const goods = findGoods(body.data.goods_id);
    if (!goods) {
      return reply.code(404).send({ ok: false, message: '商品不存在' });
    }
    const sql = getSql();
    const result = await sql.begin(async (tx) => {
      const rows = await tx<{ gold: number; shop_owned: Record<string, number>; shop_daily: Record<string, number>; shop_day: string }[]>`
        select gold, shop_owned, shop_daily, shop_day from users where uid = ${uid} for update
      `;
      const user = rows[0];
      if (!user) {
        return { status: 404, message: '账号不存在' };
      }
      const owned = user.shop_owned || {};
      const today = dayKey();
      const daily = user.shop_day === today ? (user.shop_daily || {}) : {};
      if (goods.effect_type === 'skin' && (owned[goods.goods_id] || 0) > 0) {
        return { status: 400, message: '已拥有' };
      }
      if (goods.daily_limit > 0 && (daily[goods.goods_id] || 0) >= goods.daily_limit) {
        return { status: 400, message: '今日兑换次数已用完' };
      }
      if (user.gold < goods.coin_price) {
        return { status: 400, message: `还差 ${goods.coin_price - user.gold} 金币` };
      }
      owned[goods.goods_id] = (owned[goods.goods_id] || 0) + 1;
      daily[goods.goods_id] = (daily[goods.goods_id] || 0) + 1;
      const gold = user.gold - goods.coin_price;
      await tx`
        update users set
          gold = ${gold},
          shop_owned = ${tx.json(owned)},
          shop_daily = ${tx.json(daily)},
          shop_day = ${today}
        where uid = ${uid}
      `;
      return {
        status: 200,
        message: `兑换成功，获得${goods.goods_name}`,
        gold,
        owned,
        daily,
        day: today,
      };
    });
    if (result.status !== 200) {
      return reply.code(result.status).send({ ok: false, message: result.message });
    }
    const fresh = await findUser(uid);
    return {
      ok: true,
      message: result.message,
      gold: fresh?.gold ?? result.gold,
      shop: {
        owned: result.owned,
        dailyBought: result.daily,
        day: result.day,
      },
    };
  });

  /** 使用提示卡、重置券。皮肤不能消耗。剩余数量写回 shop_owned。 */
  app.post('/shop/consume', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const body = z.object({
      goods_id: z.string(),
      count: z.number().int().min(1).max(99),
    }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '消耗参数不正确' });
    }
    const goods = findGoods(body.data.goods_id);
    if (!goods || goods.effect_type === 'skin') {
      return reply.code(400).send({ ok: false, message: '该物品不能消耗' });
    }
    const sql = getSql();
    const today = dayKey();
    const count = body.data.count;
    const result = await sql.begin(async (tx) => {
      const rows = await tx<{
        shop_owned: Record<string, number>;
        shop_daily: Record<string, number>;
        shop_day: string;
      }[]>`
        select shop_owned, shop_daily, shop_day from users where uid = ${uid} for update
      `;
      const user = rows[0];
      if (!user) {
        return { status: 404, message: '账号不存在' };
      }
      const owned = { ...(user.shop_owned || {}) };
      const have = owned[goods.goods_id] || 0;
      if (have < count) {
        return { status: 400, message: '数量不足' };
      }
      owned[goods.goods_id] = have - count;
      await tx`update users set shop_owned = ${tx.json(owned)} where uid = ${uid}`;
      const sameDay = user.shop_day === today;
      return {
        status: 200,
        message: '',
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
    return { ok: true, shop: result.shop };
  });
}
