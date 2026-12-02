import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUid } from '../../common/auth.js';
import { getSql } from '../../db/client.js';
import { findRechargeGoods } from './goods.js';

/** 支付渠道还没接。当前下单一律记成功，并把金币加进 users.gold。 */
const CHANNEL = '微信';

export async function rechargeRoutes(app: FastifyInstance) {
  app.get('/recharge/records', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const sql = getSql();
    const rows = await sql<{
      id: string;
      goods_id: string;
      price_yuan: number;
      gold: number;
      channel: string;
      status: number;
      created_at: string;
    }[]>`
      select id, goods_id, price_yuan, gold, channel, status, created_at
      from recharge_orders
      where uid = ${uid}
      order by id desc
      limit 50
    `;
    return {
      ok: true,
      records: rows.map((row) => ({
        id: Number(row.id),
        goods_id: row.goods_id,
        price_yuan: row.price_yuan,
        gold: row.gold,
        channel: row.channel,
        status: row.status,
        created_at: Number(row.created_at) || 0,
      })),
    };
  });

  app.post('/recharge/order', async (req, reply) => {
    const uid = await requireUid(req, reply);
    if (!uid) {
      return;
    }
    const body = z.object({ goods_id: z.string() }).safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, message: '缺少充值档位' });
    }
    const goods = findRechargeGoods(body.data.goods_id);
    if (!goods) {
      return reply.code(404).send({ ok: false, message: '充值档位不存在' });
    }
    const sql = getSql();
    const now = Date.now();
    const result = await sql.begin(async (tx) => {
      const rows = await tx<{ gold: number }[]>`
        select gold from users where uid = ${uid} for update
      `;
      const user = rows[0];
      if (!user) {
        return { status: 404 as const, message: '账号不存在' };
      }
      const gold = user.gold + goods.gold;
      await tx`update users set gold = ${gold} where uid = ${uid}`;
      const inserted = await tx<{ id: string }[]>`
        insert into recharge_orders (uid, goods_id, price_yuan, gold, channel, status, created_at)
        values (${uid}, ${goods.goods_id}, ${goods.price_yuan}, ${goods.gold}, ${CHANNEL}, 1, ${now})
        returning id
      `;
      return {
        status: 200 as const,
        message: `充值成功，获得${goods.gold}金币`,
        gold,
        record: {
          id: Number(inserted[0]?.id) || 0,
          goods_id: goods.goods_id,
          price_yuan: goods.price_yuan,
          gold: goods.gold,
          channel: CHANNEL,
          status: 1,
          created_at: now,
        },
      };
    });
    if (result.status !== 200) {
      return reply.code(result.status).send({ ok: false, message: result.message });
    }
    return { ok: true, message: result.message, gold: result.gold, record: result.record };
  });
}
