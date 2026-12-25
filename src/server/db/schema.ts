import { pgTable, text, uuid } from "drizzle-orm/pg-core";

export const events = pgTable("events", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  memo: text(),
});
