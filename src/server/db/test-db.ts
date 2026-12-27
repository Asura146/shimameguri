import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Database } from "./index";
import * as schema from "./schema";

/** テスト用の空の DB。メモリの中で動く PostgreSQL に、本番と同じマイグレーションを当てる。 */
export async function createTestDb(): Promise<Database> {
  const db = drizzle({ client: new PGlite(), schema, casing: "snake_case" });
  await migrate(db, { migrationsFolder: "drizzle" });
  return db;
}
