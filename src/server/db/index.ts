import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/** 本物の PostgreSQL と、テスト用の PGlite のどちらも受け取れる型。 */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

let db: Database | undefined;

/** ビルド中は接続先が無いので、最初に使うときにつなぐ。 */
export function getDb(): Database {
  if (!db) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    // 待機中の接続が切れただけでアプリごと落ちないようにする。次に使うときにつなぎ直される。
    pool.on("error", (error) => console.error("DBの接続が切れた", error));
    db = drizzle({ client: pool, schema, casing: "snake_case" });
  }
  return db;
}
