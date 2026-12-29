import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { ERRAND_FALLBACKS, ERRAND_STATUSES } from "../errand-rules";
import { IMAGE_TYPES } from "../image-rules";
import { IMPORT_ROUTES, IMPORT_STATUSES, type ImportedPost } from "../import-rules";
import { ITEM_KINDS, PRIORITIES, PURCHASE_SOURCES, PURCHASE_STATUSES } from "../item-rules";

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
    /** 作った人。見てよいかどうかは、これではなく event-access.ts で決める。 */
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

/** イベントの持ち主。開けるのは、この人と、グループで共有された人だけ(event-access.ts)。 */
export const eventMembers = pgTable(
  "event_members",
  {
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 持ち主だけ。ほかの人には、グループ(group_members)を通して見せる。 */
    role: text({ enum: ["owner"] }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.userId] }), index().on(table.userId)],
);

// --- グループ ---

/** 即売会ごとに作る、リストを見せ合う仲間。 */
export const groups = pgTable(
  "groups",
  {
    /** 端末が決める。送り直しても、同じグループが2つできないようにする。 */
    id: uuid().primaryKey(),
    /** 作った人。招待と、メンバーを外すことができる。 */
    ownerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text().notNull(),
    createdAt,
  },
  (table) => [index().on(table.ownerId)],
);

/** グループに入っている人と、その人が共有しているイベント。作った人も入れる。 */
export const groupMembers = pgTable(
  "group_members",
  {
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 必ず本人のイベント。共有したあとに削除したら null になり、選び直すまで何も見せない。 */
    eventId: uuid().references(() => events.id, { onDelete: "set null" }),
    /** 参加した順に並べるために使う。 */
    createdAt,
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.userId] }),
    index().on(table.userId),
    index().on(table.eventId),
  ],
);

/** グループへの招待リンク。期限までは、何人でも使える。 */
export const groupInvites = pgTable(
  "group_invites",
  {
    id: uuid().primaryKey().defaultRandom(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    /** リンクに入れる、推測できない文字列。知っている人は誰でも参加できるので、作った人にだけ見せる。 */
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt,
  },
  (table) => [index().on(table.groupId)],
);

// --- 画像 ---

/**
 * 画像。中身は IMAGE_STORAGE_DIR に置き、見てよいかどうかは、イベントを開けるかどうかで決める。
 * サークルのアイコン、お品書き、頒布物、突発購入、会場マップのページのどれか1つから使う。中身は書き換えず、替えるときは新しく作る。
 */
export const images = pgTable(
  "images",
  {
    /** 端末が決める。送り直しても、同じ画像が2つできないようにする。 */
    id: uuid().primaryKey(),
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    type: text({ enum: IMAGE_TYPES }).notNull(),
    /** サムネイルも含めた、保存している量。 */
    bytes: integer().notNull(),
    createdAt,
  },
  (table) => [index().on(table.eventId)],
);

// --- サークルと配置 ---

/**
 * サークル。どのイベントのものかは exhibits で決まり、必ず1つ以上の配置を持つ。
 * 人やイベントをまたいで同じ行を使うと、ほかの人の編集が見えてしまうので、登録のたびに作る。
 */
export const circles = pgTable("circles", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  iconImageId: uuid().references(() => images.id, { onDelete: "set null" }),
  /** 著者と配置も含めて、保存のたびに1増える。使い方は events と同じ。 */
  version: integer().notNull().default(1),
  createdAt,
  updatedAt,
});

/** サークルの著者。合同サークルでは2人以上になり、入力した順に並べる。 */
export const circleAuthors = pgTable(
  "circle_authors",
  {
    circleId: uuid()
      .notNull()
      .references(() => circles.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    /** 名前と X の ID は、どちらかが空でもよい。 */
    name: text().notNull(),
    /** @ を除いた X の ID。 */
    xHandle: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.circleId, table.position] })],
);

/** 開催日ごとの配置。1つのサークルに、1日1つまで。 */
export const exhibits = pgTable(
  "exhibits",
  {
    id: uuid().primaryKey().defaultRandom(),
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    circleId: uuid()
      .notNull()
      .references(() => circles.id, { onDelete: "cascade" }),
    /** 配置がある開催日は消せない。日を外しただけで、登録したものまで消えないようにする。 */
    dayId: uuid()
      .notNull()
      .references(() => eventDays.id),
    /** 入力されたままのスペース番号。hall から side は、これをテンプレートの書式で分けたもの。 */
    spaceRaw: text().notNull().default(""),
    /** 分けられなければ、4つとも null。 */
    hall: text(),
    block: text(),
    number: integer(),
    side: text(),
    visitOrder: integer(),
    memo: text().notNull().default(""),
  },
  (table) => [index().on(table.eventId), index().on(table.circleId), index().on(table.dayId)],
);

/** お品書き。1つの配置に何枚か付き、登録した順に並べる。 */
export const menuImages = pgTable(
  "menu_images",
  {
    imageId: uuid()
      .primaryKey()
      .references(() => images.id, { onDelete: "cascade" }),
    exhibitId: uuid()
      .notNull()
      .references(() => exhibits.id, { onDelete: "cascade" }),
  },
  (table) => [index().on(table.exhibitId)],
);

// --- 会場マップ ---

/** 会場マップ。1つの PDF が1件になる。PDF は残さず、端末で画像にしたページだけを持つ。 */
export const maps = pgTable(
  "maps",
  {
    /** 端末が決める。送り直しても、同じマップが2つできないようにする。 */
    id: uuid().primaryKey(),
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** null は全日共通。配置と同じく、マップがある開催日は消せない。 */
    dayId: uuid().references(() => eventDays.id),
    name: text().notNull(),
    /** PDF のページ数。ページの画像は1枚ずつ届くので、途中で止まるとこれより少なくなる。 */
    pageCount: integer().notNull(),
    createdAt,
  },
  (table) => [index().on(table.eventId), index().on(table.dayId)],
);

export const mapPages = pgTable(
  "map_pages",
  {
    imageId: uuid()
      .primaryKey()
      .references(() => images.id, { onDelete: "cascade" }),
    mapId: uuid()
      .notNull()
      .references(() => maps.id, { onDelete: "cascade" }),
    pageNo: integer().notNull(),
    /** 画像の縦横。通信なしでも、画像を読む前に表示の枠を決められる。 */
    width: integer().notNull(),
    height: integer().notNull(),
  },
  (table) => [uniqueIndex().on(table.mapId, table.pageNo)],
);

/** 配置の位置を示すピン。1つの配置に、ページごとに1本まで。 */
export const pins = pgTable(
  "pins",
  {
    pageId: uuid()
      .notNull()
      .references(() => mapPages.imageId, { onDelete: "cascade" }),
    exhibitId: uuid()
      .notNull()
      .references(() => exhibits.id, { onDelete: "cascade" }),
    /** ページの左上を 0、右下を 1 とした位置。表示する大きさに左右されない。 */
    x: doublePrecision().notNull(),
    y: doublePrecision().notNull(),
  },
  (table) => [primaryKey({ columns: [table.pageId, table.exhibitId] }), index().on(table.exhibitId)],
);

// --- 頒布物と購入 ---

/** 頒布物。配置に付くので、2日出るサークルでは日ごとに登録する。 */
export const items = pgTable(
  "items",
  {
    id: uuid().primaryKey().defaultRandom(),
    exhibitId: uuid()
      .notNull()
      .references(() => exhibits.id, { onDelete: "cascade" }),
    title: text().notNull(),
    kind: text({ enum: ITEM_KINDS }).notNull(),
    /** 1つの価格(円)。null はまだ分からない。 */
    price: integer(),
    imageId: uuid().references(() => images.id, { onDelete: "set null" }),
    /** 数量と優先度も含めて、編集のたびに1増える。使い方は events と同じ。 */
    version: integer().notNull().default(1),
    createdAt,
    updatedAt,
  },
  (table) => [index().on(table.exhibitId)],
);

/**
 * 購入。頒布物を登録すると、自分が買うものとして1件できる。
 * リストに無いものをその場で買った「突発購入」も、頒布物の無い購入としてここに入れる。
 * 圏外でも記録できるよう、ID は端末で作る。
 */
export const purchases = pgTable(
  "purchases",
  {
    id: uuid().primaryKey(),
    source: text({ enum: PURCHASE_SOURCES }).notNull().default("planned"),
    /** 買う予定の頒布物。突発購入では null にし、後から紐づけたものは linkedItemId に入れる。 */
    itemId: uuid().references(() => items.id, { onDelete: "cascade" }),
    /** 買う人。ふだんは登録した人で、お使いを承諾した人がいる間はその人になる。 */
    assigneeId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    qty: integer().notNull(),
    priority: text({ enum: PRIORITIES }).notNull(),
    status: text({ enum: PURCHASE_STATUSES }).notNull().default("planned"),
    /** 実際に払った合計(円)。購入済のときだけ入る。null は、払った額が分からない。 */
    paidAmount: integer(),
    /**
     * 状況と支払額を、端末で記録した日時。まだ記録していなければ null。使い方は record-rules.ts を見る。
     * updatedAt は頒布物の編集やサーバに届いた時刻でも変わるので、記録の新しさには使えない。
     */
    recordedAt: timestamp({ withTimezone: true }),
    // --- ここから version までは、突発購入だけで使う。数量は1、優先度は want で固定する ---
    eventId: uuid().references(() => events.id, { onDelete: "cascade" }),
    /** 買った日。その開催日が外されたら null になる。配置に紐づけたら、配置の開催日を優先する。 */
    dayId: uuid().references(() => eventDays.id, { onDelete: "set null" }),
    /** 入力されたままの、サークル名かスペース番号。 */
    place: text(),
    /** 後から紐づけた配置と頒布物。払った記録なので、紐づけた先が消されても購入は残す。 */
    exhibitId: uuid().references(() => exhibits.id, { onDelete: "set null" }),
    linkedItemId: uuid().references(() => items.id, { onDelete: "set null" }),
    /** 買ったものの写真。 */
    imageId: uuid().references(() => images.id, { onDelete: "set null" }),
    /** 編集のたびに1増える。使い方は events と同じ。 */
    version: integer().notNull().default(1),
    createdAt,
    updatedAt,
  },
  (table) => [
    index().on(table.itemId),
    index().on(table.assigneeId),
    index().on(table.eventId),
    index().on(table.dayId),
    index().on(table.exhibitId),
    index().on(table.linkedItemId),
    check(
      "purchases_source_check",
      sql`(${table.source} = 'planned' and ${table.itemId} is not null) or (${table.source} = 'impulse' and ${table.itemId} is null and ${table.eventId} is not null and ${table.place} is not null and ${table.paidAmount} is not null)`,
    ),
  ],
);

// --- お使い ---

/**
 * お使いの約束。買った記録は purchases に1件だけ持ち、受託者のイベントには写さない。
 * 依頼者は、購入が入っているイベントの持ち主。1つの購入に何行か付くが、返事待ちと承諾は合わせて1行だけ。
 */
export const errands = pgTable(
  "errands",
  {
    /** 端末が決める。送り直しても、同じ依頼が2つできないようにする。 */
    id: uuid().primaryKey(),
    purchaseId: uuid()
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    /** 頼んだときのグループ。承諾したお使いは、グループが消えても残す。 */
    groupId: uuid().references(() => groups.id, { onDelete: "set null" }),
    /** 受託者。 */
    assigneeId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 当日リストに出す、受託者のイベント。 */
    assigneeEventId: uuid().references(() => events.id, { onDelete: "set null" }),
    /** 上限の金額(合計、円)。null は決めていない。 */
    maxPrice: integer(),
    fallback: text({ enum: ERRAND_FALLBACKS }).notNull(),
    status: text("request_status", { enum: ERRAND_STATUSES }).notNull().default("pending"),
    /** 頼む内容が変わるたびに1増える。古い内容を見たままの承諾を断るために使う。 */
    version: integer().notNull().default(1),
    /** 最後に承諾した日時。一度でも承諾した人からは、取り消したあとに届いた「購入済」も受け取る。 */
    acceptedAt: timestamp({ withTimezone: true }),
    handedOver: boolean().notNull().default(false),
    createdAt,
  },
  (table) => [
    uniqueIndex("errands_active_index")
      .on(table.purchaseId)
      .where(sql`${table.status} in ('pending', 'accepted')`),
    index().on(table.purchaseId),
    index().on(table.groupId),
    index().on(table.assigneeId),
    index().on(table.assigneeEventId),
  ],
);

// --- 立替の精算 ---

/**
 * 立替の精算。決済はアプリの外で行い、済んだことだけを記録する。
 * 残りの金額は、お使いで払った額の合計から、取り消していない精算を引いて出す。精算のあとに支払額が変わると、差額が残る。
 */
export const settlements = pgTable(
  "settlements",
  {
    /** 端末が決める。送り直しても、同じ精算が2つできないようにする。 */
    id: uuid().primaryKey(),
    /** 依頼者のイベント。 */
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** お金を渡した人と受け取った人。ふだんは依頼者から受託者へ、もらい過ぎを返すときは逆になる。 */
    fromUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    toUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    amount: integer().notNull(),
    settledAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** 記録した人。2人のどちらでも記録できる。 */
    recordedById: uuid().references(() => users.id, { onDelete: "set null" }),
    /** 取り消しても、履歴として残す。 */
    cancelledAt: timestamp({ withTimezone: true }),
    cancelledById: uuid().references(() => users.id, { onDelete: "set null" }),
  },
  (table) => [
    index().on(table.eventId),
    index().on(table.fromUserId),
    index().on(table.toUserId),
    check("settlements_amount_check", sql`${table.amount} > 0`),
  ],
);

/**
 * お使いで払った額の、変更の履歴。書き換えも削除もしない。
 * お使いや頒布物が消えても読めるよう、どれのことかは名前で持つ。
 */
export const paymentChanges = pgTable(
  "payment_changes",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** 依頼者のイベント。 */
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** 受託者。支払額を記録できるのは、この人だけ。 */
    assigneeId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    assigneeEventId: uuid().references(() => events.id, { onDelete: "set null" }),
    title: text().notNull(),
    statusBefore: text({ enum: PURCHASE_STATUSES }).notNull(),
    amountBefore: integer(),
    statusAfter: text({ enum: PURCHASE_STATUSES }).notNull(),
    amountAfter: integer(),
    /** サーバに届いた日時。圏外での記録も、残りの金額が変わった順に並ぶ。 */
    createdAt,
  },
  (table) => [index().on(table.eventId, table.assigneeId), index().on(table.assigneeId), index().on(table.assigneeEventId)],
);

// --- 通知 ---

/**
 * 通知の送り先。端末ごとに、ログイン(sessions)に付けて持つ。
 * ログアウトやパスワードの変更でログインが消えると、一緒に消えて届かなくなる。
 */
export const pushSubscriptions = pgTable("push_subscriptions", {
  sessionId: uuid()
    .primaryKey()
    .references(() => sessions.id, { onDelete: "cascade" }),
  /** 端末ごとに違う、届けるサービスの URL。 */
  endpoint: text().notNull().unique(),
  /** 中身を、その端末だけが読めるように暗号化する鍵。 */
  p256dh: text().notNull(),
  auth: text().notNull(),
  createdAt,
});

// --- お品書きの取り込み ---

/**
 * 取り込んだポスト。確定するまでは下書きで、サークルや頒布物には何も書かない。
 * スペース番号と開催日は、読むたびに本文から読み取る。取り込んだ後にイベントの開催日を直しても、合うようにする。
 */
export const agentRuns = pgTable(
  "agent_runs",
  {
    /** 端末が決める。送り直しても、同じ下書きが2つできないようにする。 */
    id: uuid().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** 貼り付けられたままの、ポストの URL と本文。どちらも空なら、画像だけの取り込み。 */
    inputUrl: text().notNull(),
    inputText: text().notNull(),
    /** 何で読み取ったか。いまは、アプリ内のルール(パーサ)だけ。 */
    route: text({ enum: IMPORT_ROUTES }).notNull().default("parser"),
    output: jsonb("output_json").$type<ImportedPost>().notNull(),
    status: text({ enum: IMPORT_STATUSES }).notNull().default("draft"),
    /** 確定して保存したサークル。 */
    circleId: uuid().references(() => circles.id, { onDelete: "set null" }),
    createdAt,
  },
  (table) => [index().on(table.eventId, table.userId), index().on(table.userId), index().on(table.circleId)],
);
