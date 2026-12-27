import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp({ withTimezone: true })
  .notNull()
  .defaultNow()
  .$onUpdate(() => new Date());

// --- 認証。users・sessions・accounts・verifications の項目名は Better Auth が決めている ---

export const users = pgTable("users", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  /** 小文字にそろえて入れる。Better Auth がログインのときに小文字にして探すため。 */
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text("avatar_url"),
  createdAt,
  updatedAt,
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt,
    updatedAt,
  },
  (table) => [index().on(table.userId)],
);

/** ログインの方法。パスワードなら providerId が credential で、password にハッシュが入る。 */
export const accounts = pgTable(
  "accounts",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    providerId: text().notNull(),
    accountId: text().notNull(),
    password: text(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    createdAt,
    updatedAt,
  },
  (table) => [index().on(table.userId), uniqueIndex().on(table.providerId, table.accountId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid().primaryKey().defaultRandom(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt,
    updatedAt,
  },
  (table) => [index().on(table.identifier)],
);

// --- イベント ---

/** 即売会ごとの、スペース番号の書き方。中身はマイグレーションで入れる。 */
export const eventTemplates = pgTable("event_templates", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  /** スペース番号を分ける正規表現。null なら書式を決めない。 */
  spacePattern: text(),
  /** 選べるホールとブロック。空なら決めていない。 */
  hallLabels: text().array().notNull(),
  blockLabels: text().array().notNull(),
  hasAbSide: boolean().notNull(),
});

export const events = pgTable(
  "events",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** 作った人。見てよいかどうかは、これではなく event_members で決める。 */
    ownerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    templateId: uuid()
      .notNull()
      .references(() => eventTemplates.id),
    name: text().notNull(),
    venue: text().notNull().default(""),
    /** イベント全体の予算(円)。null は決めていない。開催日ごとの予算とは別に決める。 */
    budget: integer(),
    memo: text().notNull().default(""),
    /** 保存のたびに1増える。古い画面からの保存で、ほかの端末の変更を消さないために使う。 */
    version: integer().notNull().default(1),
    createdAt,
    updatedAt,
  },
  (table) => [index().on(table.ownerId)],
);

/** 開催日。「1日目」などの呼び方は保存せず、日付の順から決める。 */
export const eventDays = pgTable(
  "event_days",
  {
    id: uuid().primaryKey().defaultRandom(),
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    date: date().notNull(),
    budget: integer(),
  },
  (table) => [index().on(table.eventId)],
);

/** イベントを開ける人。ここに行が無い人には、イベントがあることも教えない。 */
export const eventMembers = pgTable(
  "event_members",
  {
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** いまは作った人だけ。ほかの権限は招待と一緒に足す。 */
    role: text({ enum: ["owner"] }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.userId] }), index().on(table.userId)],
);
