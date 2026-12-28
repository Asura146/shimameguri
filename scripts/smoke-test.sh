#!/usr/bin/env bash
# 本番用のイメージを deploy/compose.yaml で起動し、応答を確かめる。
# 使い方: scripts/smoke-test.sh <イメージのタグ(コミット番号)>
set -euo pipefail

export IMAGE_TAG="${1:?コミット番号を指定する}"
export APP_BIND="127.0.0.1:${SMOKE_PORT:-3100}"
export POSTGRES_PASSWORD=smoke-test-only
export BETTER_AUTH_URL="http://$APP_BIND"
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
export BETTER_AUTH_SECRET

cd "$(dirname "$0")/.."
# 名前を分け、終わったときにこの確認用のDBだけを消す。
compose() { docker compose -p shimameguri-smoke -f deploy/compose.yaml "$@"; }
finish() {
  code=$?
  if [ "$code" -ne 0 ]; then compose logs --no-color --tail 50 || true; fi
  compose down -v --timeout 5 >/dev/null 2>&1 || true
  exit "$code"
}
trap finish EXIT

compose up -d --wait --wait-timeout 90 --pull missing

body=$(curl -fsS --max-time 5 "http://$APP_BIND/api/health")
echo "health: $body"
test "$body" = "{\"status\":\"ok\",\"commit\":\"$IMAGE_TAG\"}"

curl -fsS --max-time 5 -o /dev/null "http://$APP_BIND/"

# 端末に保存するものが1つでも取れないと、圏外で開く準備が全部失敗する。
curl -fsS --max-time 5 -o /dev/null "http://$APP_BIND/manifest.webmanifest"
urls=$(curl -fsS --max-time 5 "http://$APP_BIND/sw.js" | grep -oE 'url:"[^"]+"' | cut -d'"' -f2)
grep -qx / <<<"$urls"
while read -r url; do curl -fsS --max-time 5 -o /dev/null "http://$APP_BIND$url"; done <<<"$urls"
# マップの登録に使う。イメージに入れ忘れると、PDF を開けない。
for file in pdf.min.mjs pdf.worker.min.mjs cmaps/UniJIS-UTF16-H.bcmap; do
  curl -fsS --max-time 5 -o /dev/null "http://$APP_BIND/pdfjs/$file"
done
echo "offline files: $(wc -l <<<"$urls" | tr -d ' ')"

table=$(compose exec -T db psql -U app -d shimameguri -tAc "select to_regclass('public.events')")
echo "table: $table"
test "$table" = events

# アカウントを作り、ログインしたときだけ API を使える。
me() { curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "$@" "http://$APP_BIND/api/me"; }
test "$(me)" = 401
password=$(openssl rand -hex 16)
compose run --rm --no-deps -T migrate node set-user.cjs smoke@example.com 確認用 <<<"$password"
cookie=$(curl -fsS --max-time 5 -o /dev/null -D - "http://$APP_BIND/api/auth/sign-in/email" \
  -H 'Content-Type: application/json' -H "Origin: http://$APP_BIND" \
  -d "{\"email\":\"smoke@example.com\",\"password\":\"$password\"}" |
  sed -n 's/^set-cookie: \([^;]*\).*/\1/Ip' | head -n 1)
test "$(me -H "Cookie: $cookie")" = 200
echo "login: ok"

# マイグレーションで入れたテンプレートを使って、イベントを作れる。
api() { curl -fsS --max-time 5 -H "Cookie: $cookie" -H 'Content-Type: application/json' "$@"; }
template=$(api "http://$APP_BIND/api/event-templates" | grep -oE '"id":"[^"]+"' | head -n 1 | cut -d'"' -f4)
event=$(api "http://$APP_BIND/api/events" -d "{\"id\":\"00000000-0000-4000-8000-000000000001\",\"name\":\"確認用\",\"venue\":\"\",\"memo\":\"\",\"templateId\":\"$template\",\"budget\":null,\"days\":[{\"date\":\"2026-12-30\",\"budget\":null}]}" | cut -d'"' -f4)
api -o /dev/null "http://$APP_BIND/api/events/$event"
curl -fsS --max-time 5 -o /dev/null "http://$APP_BIND/events/$event"
echo "event: ok"

# 画像を保存でき、ログアウトすると見えず、app を作り直しても残る。
day=$(api "http://$APP_BIND/api/events/$event" | grep -oE '"days":\[\{"id":"[^"]+"' | cut -d'"' -f6)
circle=00000000-0000-4000-8000-000000000002
image="http://$APP_BIND/api/events/$event/images/00000000-0000-4000-8000-000000000003"
api -o /dev/null "http://$APP_BIND/api/events/$event/circles" -d "{\"id\":\"$circle\",\"name\":\"確認用\",\"authors\":[],\"exhibits\":[{\"dayId\":\"$day\",\"spaceRaw\":\"\",\"visitOrder\":null,\"memo\":\"\"}]}"
api -o /dev/null -X PUT "$image?kind=icon&targetId=$circle" --data-binary @src/app/apple-icon.png
compose up -d --no-deps --force-recreate --wait --wait-timeout 60 app
api -o /dev/null "$image/full"
api -o /dev/null "$image/thumb"
test "$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "$image/full")" = 401
echo "image: ok"

# もう一度動かしても、適用済みのものは実行されない。
compose run --rm --no-deps -T migrate </dev/null
applied=$(compose exec -T db psql -U app -d shimameguri -tAc "select count(*) from drizzle.__drizzle_migrations")
echo "migrations: $applied"
test "$applied" = "$(find drizzle -name '*.sql' | wc -l | tr -d ' ')"

echo "OK"
