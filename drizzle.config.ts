import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  // src/server/db/index.ts とそろえる。
  casing: "snake_case",
  dbCredentials: { url: process.env.DATABASE_URL! },
});
