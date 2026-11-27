import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import { config } from '../config.js';

let sqlClient: Sql | null = null;
let db: PostgresJsDatabase | null = null;

export function hasDatabase(): boolean {
  return config.databaseUrl.startsWith('postgres');
}

export function getSql(): Sql {
  if (!hasDatabase()) {
    throw new Error('未配置 DATABASE_URL');
  }
  if (!sqlClient) {
    sqlClient = postgres(config.databaseUrl, { max: 5 });
  }
  return sqlClient;
}

/** 有 DATABASE_URL 时才建立连接，健康检查不依赖数据库。 */
export function getDb(): PostgresJsDatabase {
  if (!db) {
    db = drizzle(getSql());
  }
  return db;
}
