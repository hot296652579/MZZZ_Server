import { getSql } from '../../db/client.js';
import { dayKey } from '../../common/auth.js';

export interface LevelRow {
  cleared: boolean;
  stars: number;
  firstPaid: boolean;
  starPaid: boolean;
}

export interface LevelRecord {
  levels: Record<string, LevelRow>;
  chapters: Record<string, boolean>;
  signDay: string;
}

export interface UserRow {
  uid: string;
  account_type: number;
  phone: string | null;
  device_ids: string[];
  deleting_state: number;
  delete_deadline: number;
  is_test_account: boolean;
  gold: number;
  level: number;
  avatar_id: string;
  handbook_unlocked: string[];
  hint_levels: Record<string, { freeUsed: number; unlocked: number }>;
  level_record: LevelRecord;
  shop_owned: Record<string, number>;
  shop_daily: Record<string, number>;
  shop_day: string;
  level_progress: Record<string, unknown>;
}

const emptyRecord = (): LevelRecord => ({ levels: {}, chapters: {}, signDay: '' });

export async function findUser(uid: string): Promise<UserRow | null> {
  const sql = getSql();
  const rows = await sql<UserRow[]>`select * from users where uid = ${uid} limit 1`;
  return rows[0] ? normalize(rows[0]) : null;
}

export async function findUserByPhone(phone: string): Promise<UserRow | null> {
  const sql = getSql();
  const rows = await sql<UserRow[]>`select * from users where phone = ${phone} limit 1`;
  return rows[0] ? normalize(rows[0]) : null;
}

function normalize(row: UserRow): UserRow {
  return {
    ...row,
    delete_deadline: Number(row.delete_deadline) || 0,
    device_ids: row.device_ids || [],
    handbook_unlocked: row.handbook_unlocked || [],
    hint_levels: row.hint_levels || {},
    level_record: row.level_record?.levels ? row.level_record : emptyRecord(),
    shop_owned: row.shop_owned || {},
    shop_daily: row.shop_daily || {},
    level_progress: row.level_progress || {},
  };
}

export function maskPhone(phone: string | null): string {
  if (!phone || phone.length < 7) {
    return '';
  }
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

export async function loadRealname(uid: string) {
  const sql = getSql();
  const rows = await sql<{
    realname_state: number;
    age_group: number;
    birth_month: string;
    id_hash: string;
    verify_time: string | number;
  }[]>`
    select realname_state, age_group, birth_month, id_hash, verify_time
    from realname_results where uid = ${uid} limit 1
  `;
  const row = rows[0];
  if (!row) {
    return undefined;
  }
  return {
    realname_state: row.realname_state,
    age_group: row.age_group,
    birth_month: row.birth_month,
    id_hash: row.id_hash,
    verify_time: Number(row.verify_time) || 0,
  };
}

export async function loadAnti(uid: string) {
  const day = dayKey();
  const sql = getSql();
  const rows = await sql<{
    day: string;
    daily_play_seconds: number;
    reminded15: boolean;
    reminded5: boolean;
  }[]>`
    select day, daily_play_seconds, reminded15, reminded5
    from anti_daily where uid = ${uid} and day = ${day} limit 1
  `;
  const row = rows[0];
  if (!row) {
    return { day, daily_play_seconds: 0, reminded15: false, reminded5: false };
  }
  return {
    day: row.day,
    daily_play_seconds: row.daily_play_seconds,
    reminded15: row.reminded15,
    reminded5: row.reminded5,
  };
}

export async function toProfile(user: UserRow) {
  const shopDay = user.shop_day === dayKey() ? user.shop_day : dayKey();
  const dailyBought = user.shop_day === shopDay ? user.shop_daily : {};
  return {
    uid: user.uid,
    account_type: user.account_type,
    phone: maskPhone(user.phone),
    gold: user.gold,
    level: user.level,
    avatar_id: user.avatar_id || '01',
    handbook_unlocked: user.handbook_unlocked,
    hint_levels: user.hint_levels,
    level_record: user.level_record,
    shop: {
      owned: user.shop_owned,
      dailyBought,
      day: shopDay,
    },
    level_progress: user.level_progress,
    realname: await loadRealname(user.uid),
    anti: await loadAnti(user.uid),
    deleting_state: user.deleting_state,
    delete_deadline: user.delete_deadline,
  };
}

/** 登录时处理注销冷静期：到期则标记已注销，未到期则恢复。 */
export async function settleDelete(user: UserRow): Promise<{ blocked: string; restored: boolean }> {
  if (user.deleting_state === 2) {
    return { blocked: '账号已注销', restored: false };
  }
  if (user.deleting_state !== 1) {
    return { blocked: '', restored: false };
  }
  const sql = getSql();
  if (Date.now() >= user.delete_deadline) {
    await sql`update users set deleting_state = 2 where uid = ${user.uid}`;
    user.deleting_state = 2;
    return { blocked: '账号已注销', restored: false };
  }
  await sql`update users set deleting_state = 0, delete_deadline = 0 where uid = ${user.uid}`;
  user.deleting_state = 0;
  user.delete_deadline = 0;
  return { blocked: '', restored: true };
}
