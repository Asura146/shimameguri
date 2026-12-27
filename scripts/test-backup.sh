#!/usr/bin/env bash
# deploy/backup.sh を、本物の DB とコンテナで試す。保存先は手元のフォルダ、Discord は無しにする。
# 使い方: scripts/test-backup.sh <手元にある本番用イメージのタグ>
# Linux で動かす。age と rclone が要る。
set -euo pipefail
cd "$(dirname "$0")/.."

TAG="${1:?イメージのタグを指定する}"
PORT=${TEST_PORT:-3120}
export COMPOSE_PROJECT_NAME=shimameguri-backup-test LOCK_SECONDS=1 REPORT_DAY=0
work=$(mktemp -d)

finish() {
  code=$?
  [ "$code" -eq 0 ] || { echo "--- 失敗。最後の出力:"; tail -n 40 "$work/out" 2>/dev/null || true; }
  (cd "$work" && docker compose down -v --timeout 2 >/dev/null 2>&1) || true
  rm -rf "$work"
  exit "$code"
}
trap finish EXIT

mkdir "$work/cloud"
cp deploy/compose.yaml deploy/backup.sh "$work/"
printf 'IMAGE_TAG=%s\nAPP_BIND=127.0.0.1:%s\nPOSTGRES_PASSWORD=test-only\nBETTER_AUTH_SECRET=%s\nBETTER_AUTH_URL=http://127.0.0.1:%s\n' "$TAG" "$PORT" "$(openssl rand -hex 32)" "$PORT" >"$work/.env"
touch "$work/rclone.conf" "$work/out"
echo "$work/cloud" >"$work/backup-remote"
age-keygen -o "$work/key" 2>/dev/null
age-keygen -y "$work/key" >"$work/backup-recipient"
key=$(grep AGE-SECRET-KEY "$work/key"); rm "$work/key"
wrong_key=$(age-keygen 2>/dev/null | grep AGE-SECRET-KEY)

code=0
run() { code=0; "$work/backup.sh" "$@" >"$work/out" 2>&1 || code=$?; }
sql() { (cd "$work" && docker compose exec -T db psql -U app -d "${2:-shimameguri}" -tAc "$1" </dev/null); }
saved() { find "$work/cloud" -type f | wc -l | tr -d ' '; }
said() { grep -c -- "$1" "$work/out" || true; }
check() { # 説明 実際 期待
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: '$2' (期待: '$3')"; exit 1; fi
}

(cd "$work" && docker compose up -d --wait >"$work/out" 2>&1)
sql "with owner as (insert into users (name, email) values ('確認用', 'test@example.com') returning id)
  insert into events (name, owner_id, template_id) select 'SECRET-MARKER', owner.id, t.id from owner, event_templates t limit 1" >/dev/null

# --- 保存 ---
run
check "保存できる" "$code/$(saved)" 0/1
file=$(find "$work/cloud" -type f); name=$(basename "$file")
check "暗号化されている" "$(head -c 21 "$file")" "age-encryption.org/v1"
check "ふだんの成功は通知しない" "$(said 通知:)" 0
check "作業用のファイルを残さない" "$(find "$work/state" -name 'backup.*' | wc -l | tr -d ' ')" 0
sleep 1; REPORT_DAY=$(TZ=Asia/Tokyo date +%u) run
check "決めた曜日は成功も通知する" "$code/$(said '通知: 💾.*保存数は 2')" 0/1
run list
check "一覧に出る" "$(said '\.dump\.age$')" 2

echo "$work/backup.sh/bad" >"$work/backup-remote"; run
check "送れなければ失敗として通知する" "$code/$(said '通知: ❌')" 1/1
echo "$work/cloud" >"$work/backup-remote"
(flock 8; sleep 4) 8>"$work/state/lock" & sleep 1; run; wait $!
check "更新中のまま終わらなければ通知する" "$code/$(said '通知: ❌')" 1/1
(cd "$work" && docker compose stop db >/dev/null 2>&1); run
check "DB が止まっていれば失敗として通知する" "$code/$(said '通知: ❌')/$(saved)" 1/1/2
(cd "$work" && docker compose up -d --wait >/dev/null 2>&1)

# --- 戻せるかの確認 ---
run check <<<"$key"
check "使い捨ての DB に戻せる" "$code/$(said 'public.events: 1 件')" 0/1
check "確認用のコンテナを残さない" "$(docker ps -aq --filter name=shimameguri-restore-check | wc -l | tr -d ' ')" 0
check "秘密鍵を出力しない" "$(said AGE-SECRET-KEY)" 0
run check <<<"$wrong_key"
check "違う鍵では戻せない" "$code" 1
head -c $(($(wc -c <"$file") - 20)) "$file" >"$work/cloud/db-20000101-000000.dump.age"
run check db-20000101-000000.dump.age <<<"$key"
check "欠けたファイルは失敗になる" "$code" 1

# --- 本番の入れ替え ---
sql "update events set name = 'BROKEN'" >/dev/null
run restore "$name" <<<"$key"$'\n'no
check "yes と答えなければ変えない" "$code/$(sql 'select name from events')" 1/BROKEN
run restore db-20000101-000000.dump.age <<<"$key"$'\n'yes
check "壊れたファイルでは変えない" "$code/$(sql 'select name from events')" 1/BROKEN
echo broken >"$work/bad.dump"
run restore bad.dump <<<yes
check "読めない中身では変えない" "$code/$(sql 'select name from events')" 1/BROKEN
run restore "$name" <<<"$key"$'\n'yes
check "本番に戻せる" "$code/$(sql 'select name from events')" 0/SECRET-MARKER
check "入れ替える前の DB が残る" "$(sql 'select name from events' shimameguri_old)" BROKEN
check "アプリが動いている" "$(curl -fsS "http://127.0.0.1:$PORT/api/health" | grep -c '"status":"ok"')" 1

(cd "$work" && docker compose exec -T db pg_dump -U app -d shimameguri -Fc </dev/null >local.dump)
sql "delete from events" >/dev/null
run restore local.dump <<<yes
check "更新の直前に取った手元のファイルからも戻せる(2回目の復元)" "$code/$(sql 'select name from events')" 0/SECRET-MARKER

echo "すべて合格"
