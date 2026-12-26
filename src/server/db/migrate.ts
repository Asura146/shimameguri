// 本番用。`migrate` のイメージの中で1回だけ動かす。手元と CI では `npm run db:migrate` を使う。
// 適用済みの記録は drizzle-kit と同じテーブルに残るので、どちらで動かしても二重には実行されない。
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await migrate(drizzle({ client }), { migrationsFolder: "drizzle" });
    console.log("マイグレーション完了");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
