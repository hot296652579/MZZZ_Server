import { TEST_ACCOUNTS } from '../modules/auth/testAccounts.js';
import { getSql, hasDatabase } from './client.js';

let ready = false;

export function isDbReady(): boolean {
  return ready;
}

/** 启动时建表，并补齐测试账号。库连不上时只打日志，不挡住 /health。 */
export async function ensureSchema(): Promise<void> {
  if (!hasDatabase()) {
    console.warn('未配置 DATABASE_URL，登录等接口不可用');
    return;
  }
  const sql = getSql();
  try {
    await sql`select 1`;
  } catch (err) {
    console.warn('数据库不可用，登录等接口会返回 503', err);
    return;
  }

  /**
   * 创建用户表
   * 创建刷新令牌表
   * 创建短信验证码表
   * 创建隐私同意表
   * 创建实名结果表
   * 创建防沉迷表
   */
  await sql.unsafe(`
    create table if not exists users (
      uid text primary key,
      account_type int not null,
      phone text unique,
      device_ids jsonb not null default '[]',
      deleting_state int not null default 0,
      delete_deadline bigint not null default 0,
      is_test_account boolean not null default false,
      gold int not null default 0,
      level int not null default 1,
      avatar_id text not null default '01',
      handbook_unlocked jsonb not null default '[]',
      hint_levels jsonb not null default '{}',
      level_record jsonb not null default '{"levels":{},"chapters":{},"signDay":""}',
      shop_owned jsonb not null default '{}',
      shop_daily jsonb not null default '{}',
      shop_day text not null default '',
      level_progress jsonb not null default '{}',
      created_at timestamptz not null default now()
    );
    create table if not exists refresh_tokens (
      token_hash text primary key,
      uid text not null references users(uid),
      expire_at bigint not null,
      revoked boolean not null default false
    );
    create table if not exists sms_codes (
      phone text primary key,
      code text not null,
      sent_at bigint not null,
      expire_at bigint not null,
      day text not null,
      day_count int not null,
      send_count int not null
    );
    create table if not exists privacy_agrees (
      id bigserial primary key,
      uid text,
      device_id text not null,
      version text not null,
      agree_time bigint not null
    );
    create table if not exists realname_results (
      uid text primary key references users(uid),
      realname_state int not null,
      age_group int not null,
      birth_month text not null,
      id_hash text not null,
      verify_time bigint not null
    );
    create table if not exists anti_daily (
      uid text not null references users(uid),
      day text not null,
      daily_play_seconds int not null default 0,
      reminded15 boolean not null default false,
      reminded5 boolean not null default false,
      primary key (uid, day)
    );
  `);

  for (const row of TEST_ACCOUNTS) {
    await sql`
      insert into users (
        uid, account_type, phone, is_test_account, gold, level, avatar_id
      ) values (
        ${row.uid}, 1, ${row.phone}, true, ${row.gold}, ${row.level}, '01'
      )
      on conflict (uid) do nothing
    `;
    await sql`
      insert into realname_results (
        uid, realname_state, age_group, birth_month, id_hash, verify_time
      ) values (
        ${row.uid}, ${row.realname_state}, ${row.age_group}, ${row.birth_month},
        ${'test_' + row.phone}, ${Date.now()}
      )
      on conflict (uid) do update set
        realname_state = excluded.realname_state,
        age_group = excluded.age_group,
        birth_month = excluded.birth_month,
        id_hash = excluded.id_hash,
        verify_time = excluded.verify_time
    `;
  }
  ready = true;
}
