#!/usr/bin/env bash
# deploy/update.sh を、本物の DB とコンテナで試す。GHCR と Discord だけは偽物にする。
# 使い方: scripts/test-update.sh <手元にある本番用イメージのタグ>
# Linux で動かす(flock を使うため)。
set -euo pipefail
cd "$(dirname "$0")/.."

BASE="${1:?イメージのタグを指定する}"
REPO=ghcr.io/asura146/shimameguri
PORT=${TEST_PORT:-3110}
HOOK_PORT=$((PORT + 1))
export COMPOSE_PROJECT_NAME=shimameguri-update-test WAIT_SECONDS=25

V1=$(printf '1%.0s' {1..40}); V2=$(printf '2%.0s' {1..40})
BAD_DB=$(printf '3%.0s' {1..40}); BAD_APP=$(printf '4%.0s' {1..40})
work=$(mktemp -d)
hook_pid=""

finish() {
  code=$?
  [ "$code" -eq 0 ] || { echo "--- 失敗。最後の出力:"; tail -n 40 "$work/out" 2>/dev/null || true; }
  [ -z "$hook_pid" ] || kill "$hook_pid" 2>/dev/null || true
  (cd "$work" && docker compose down -v --timeout 2 >/dev/null 2>&1) || true
  for v in "$V1" "$V2" "$BAD_DB" "$BAD_APP" main; do
    docker rmi "$REPO-app:$v" "$REPO-migrate:$v" >/dev/null 2>&1 || true
  done
  rm -rf "$work"
  exit "$code"
}
trap finish EXIT

# --- 準備 ---
make_image() { # 種類 版 追加の指定
  printf 'FROM %s\nENV COMMIT_SHA=%s\nLABEL org.opencontainers.image.revision=%s\n%s\n' \
    "$REPO-$1:$BASE" "$2" "$2" "${3:-}" | docker build -q -t "$REPO-$1:$2" - >/dev/null
}
for v in "$V1" "$V2" "$BAD_DB" "$BAD_APP"; do
  app_extra=""; migrate_extra=""
  [ "$v" != "$BAD_APP" ] || app_extra='CMD ["node", "-e", "process.exit(1)"]'
  [ "$v" != "$BAD_DB" ] || migrate_extra='CMD ["node", "-e", "process.exit(1)"]'
  make_image app "$v" "$app_extra"
  make_image migrate "$v" "$migrate_extra"
done
release() { docker tag "$REPO-app:$1" "$REPO-app:main"; }

# docker pull は、手元にあるかを見るだけにする。
# 古いイメージの掃除で、テストの元にしたイメージ(CI ではこの後 GHCR に置く)が消えないようにする。
mkdir "$work/bin"
real_docker=$(command -v docker)
cat >"$work/bin/docker" <<SHIM
#!/usr/bin/env bash
if [ "\$1" = pull ]; then exec "$real_docker" image inspect "\${@: -1}" >/dev/null; fi
if [ "\$1" = rmi ] && [[ "\$*" == *":$BASE"* ]]; then exit 0; fi
exec "$real_docker" "\$@"
SHIM
chmod +x "$work/bin/docker"

python3 - "$HOOK_PORT" "$work/notices" <<'PY' &
import http.server, json, sys
class Hook(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        with open(sys.argv[2], "a") as f:
            f.write(body["content"] + "\n")
        self.send_response(204)
        self.end_headers()
    def log_message(self, *args):
        pass
http.server.HTTPServer(("127.0.0.1", int(sys.argv[1])), Hook).serve_forever()
PY
hook_pid=$!

touch "$work/notices" "$work/out"
cp deploy/compose.yaml deploy/update.sh "$work/"
printf 'IMAGE_TAG=%s\nAPP_BIND=127.0.0.1:%s\nPOSTGRES_PASSWORD=test-only\nBETTER_AUTH_SECRET=%s\nBETTER_AUTH_URL=http://127.0.0.1:%s\n' "$V1" "$PORT" "$(openssl rand -hex 32)" "$PORT" >"$work/.env"
echo "http://127.0.0.1:$HOOK_PORT/secret-path" >"$work/discord-webhook"

run() { PATH="$work/bin:$PATH" "$work/update.sh" "$@" >"$work/out" 2>&1; }
running() { curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health"; }
notices() { wc -l <"$work/notices" | tr -d ' '; }
sql() { (cd "$work" && docker compose exec -T db psql -U app -d shimameguri -tAc "$1" </dev/null); }
check() { # 説明 実際 期待
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: '$2' (期待: '$3')"; exit 1; fi
}
check_running() { check "$1" "$(running)" "{\"status\":\"ok\",\"commit\":\"$2\"}"; }

(cd "$work" && docker compose up -d --wait >"$work/out" 2>&1)
sql "with owner as (insert into users (name, email) values ('確認用', 'test@example.com') returning id)
  insert into events (name, owner_id, template_id) select '消えてはいけない', owner.id, t.id from owner, event_templates t limit 1" >/dev/null

# --- 確認 ---
release "$V1"; run
check "同じ版なら何もしない" "$(notices)" 0

release "$V2"; touch "$work/paused"; run; rm "$work/paused"
check_running "paused の間は入れ替えない" "$V1"

(flock 8; sleep 3) 8>"$work/state/lock" & sleep 1; run; wait $!
check_running "別の更新が動いている間は始めない" "$V1"

release "$BAD_DB"; code=0; run || code=$?
check "マイグレーションの失敗を失敗として終わる" "$code" 1
check_running "マイグレーションに失敗したら今の版のまま" "$V1"
check "開始と失敗を通知する" "$(grep -c '🔄' "$work/notices")/$(grep -c '❌' "$work/notices")" 1/1
run
check "同じ失敗を繰り返さない" "$(notices)" 2

release "$BAD_APP"; code=0; run || code=$?
check "起動の失敗を失敗として終わる" "$code" 1
check_running "起動に失敗したら前の版に戻る" "$V1"
check "戻したことを通知する" "$(tail -n 1 "$work/notices" | grep -c '戻した')" 1

before=$(notices)
release "$V2"; docker tag "$REPO-migrate:$V2" "$REPO-migrate:kept"; docker rmi "$REPO-migrate:$V2" >/dev/null
run || true; run || true
check_running "取得できなければ今の版のまま" "$V1"
check "やり直しても開始の通知は1回だけ" "$(($(notices) - before))" 1
docker tag "$REPO-migrate:kept" "$REPO-migrate:$V2"; docker rmi "$REPO-migrate:kept" >/dev/null

run
check_running "新しい版に入れ替わる" "$V2"
check "取得できた後は、成功だけを通知する" "$(($(notices) - before))" 2
check ".env に新しい版が残る" "$(grep IMAGE_TAG "$work/.env")" "IMAGE_TAG=$V2"
check ".env は他の人が読めない" "$(stat -c %a "$work/.env")" 600
check "ほかの設定は変わらない" "$(grep -c -e "^APP_BIND=127.0.0.1:$PORT$" -e '^POSTGRES_PASSWORD=test-only$' "$work/.env")" 2
check "成功を通知する" "$(tail -n 1 "$work/notices" | grep -c '✅')" 1
check "データが残っている" "$(sql 'select name from events')" "消えてはいけない"
check "通知先の URL がログに出ない" "$(grep -c secret-path "$work/out" || true)" 0

backup=$(find "$work/backups" -name '*.dump' | sort | tail -n 1)
sql "create database restored" >/dev/null
(cd "$work" && docker compose exec -T db pg_restore -U app -d restored <"$backup")
restored=$(cd "$work" && docker compose exec -T db psql -U app -d restored -tAc 'select name from events' </dev/null)
check "バックアップから戻せる" "$restored" "消えてはいけない"

run rollback
check_running "rollback で1つ前に戻る" "$V1"
run
check_running "戻した後、自動では元の版に上がらない" "$V1"

docker image inspect "$REPO-app:$BASE" "$REPO-migrate:$BASE" >/dev/null
check "テストの元のイメージが残っている" "$?" 0

echo "OK"
