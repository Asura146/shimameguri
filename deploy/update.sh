#!/usr/bin/env bash
# サーバで動かす自動更新。GHCR の main が新しくなっていたら入れ替える。
#
#   update.sh              新しい版があれば入れ替える(systemd のタイマーから呼ぶ)
#   update.sh rollback     1つ前の版に戻す。戻す前の版は、自動では入れ直さない
#   update.sh test-notify  通知を試す
#
# compose.yaml と .env と同じフォルダに置き、root で動かす。同じフォルダに次を置ける。
#   discord-webhook   通知先の URL だけを書いたファイル(chmod 600)
#   paused            このファイルがある間は自動更新しない(中身は見ない)
#   state/failed      失敗した版。消すと、その版をもう一度試す
set -uo pipefail
umask 077
cd "$(dirname "$(readlink -f "$0")")" || exit 1

REPO=ghcr.io/asura146/shimameguri
WAIT_SECONDS=${WAIT_SECONDS:-90}
KEEP_BACKUPS=10
KEEP_IMAGES=3

log() { echo "$*"; }

read_env() { sed -n "s/^$1=//p" .env | tail -n 1; }

is_version() { [[ "$1" =~ ^[0-9a-f]{40}$ ]]; }

# 通知に失敗しても、更新の処理は止めない。URL は秘密なので、引数にもログにも出さない。
notify() {
  log "通知: $1"
  [ -s discord-webhook ] || { log "discord-webhook が無いので送らない"; return 1; }
  printf 'url = "%s"\n' "$(tr -d '[:space:]' <discord-webhook)" |
    curl -fsS --max-time 10 --retry 2 -o /dev/null -K - \
      -H 'Content-Type: application/json' -d "{\"content\":\"$1\"}" 2>/dev/null ||
    { log "通知を送れなかった"; return 1; }
}

# 版を指定して compose を動かす。環境変数は .env の IMAGE_TAG より優先される。
compose_at() { local tag=$1; shift; IMAGE_TAG="$tag" docker compose "$@" </dev/null; }

# app だけを入れ替え、その版が本当に応答しているところまで確かめる。
start_app() {
  compose_at "$1" up -d --no-deps --wait --wait-timeout "$WAIT_SECONDS" app || return 1
  local body
  body=$(curl -fsS --max-time 5 "http://$(read_env APP_BIND)/api/health") || return 1
  [[ "$body" == *"\"commit\":\"$1\""* ]]
}

# 途中で電源が落ちても .env が壊れないよう、別のファイルに書いてから置き換える。
save_version() {
  sed "s/^IMAGE_TAG=.*/IMAGE_TAG=$1/" .env >.env.new && mv .env.new .env
}

backup_db() {
  local file
  file="backups/$(date +%Y%m%d-%H%M%S)-before-${1:0:7}.dump"
  docker compose exec -T db pg_dump -U app -d shimameguri -Fc </dev/null >"$file.part" &&
    docker compose exec -T db pg_restore --list <"$file.part" >/dev/null &&
    mv "$file.part" "$file" && log "バックアップ: $file"
}

clean_up() {
  find backups -name '*.part' -delete
  find backups -name '*-before-*.dump' | sort -r | tail -n +$((KEEP_BACKUPS + 1)) |
    while read -r file; do rm -f -- "$file"; done
  local name tag
  for name in app migrate; do
    docker images --format '{{.Tag}}' "$REPO-$name" | grep -E '^[0-9a-f]{40}$' |
      tail -n +$((KEEP_IMAGES + 1)) | grep -vxF -e "$1" -e "$2" |
      while read -r tag; do docker rmi "$REPO-$name:$tag" >/dev/null 2>&1 || true; done
  done
}

fail() { # 失敗した版 通知文
  rm -f state/announced
  echo "$1" >state/failed
  notify "$2"
  exit 1
}

update() {
  if [ -e paused ]; then log "paused があるので何もしない"; return 0; fi

  # 通信の失敗は次の回にやり直せばよいので、失敗した版としては記録しない。
  docker pull -q "$REPO-app:main" >/dev/null || { log "GHCR を確認できなかった"; return 1; }
  local new
  new=$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$REPO-app:main")
  is_version "$new" || { log "イメージのコミット番号が読めない"; return 1; }
  [ "$new" != "$current" ] || { log "最新: ${current:0:7}"; return 0; }
  if [ "$new" = "$(cat state/failed 2>/dev/null)" ]; then
    log "前に失敗した版なので入れない: ${new:0:7}"; return 0
  fi

  log "更新: ${current:0:7} → ${new:0:7}"
  # 取得に失敗すると次の回にやり直すので、同じ版の開始は1回だけ知らせる。
  if [ "$new" != "$(cat state/announced 2>/dev/null)" ]; then
    notify "🔄 しまめぐり: ${current:0:7} → ${new:0:7} の更新を始めた"
    echo "$new" >state/announced
  fi
  local name
  for name in app migrate; do
    docker pull -q "$REPO-$name:$new" >/dev/null || { log "$name を取得できなかった"; return 1; }
  done

  backup_db "$new" ||
    fail "$new" "❌ しまめぐり ${new:0:7}: DBのバックアップに失敗。今の版 ${current:0:7} のまま"
  compose_at "$new" run --rm --no-deps -T migrate ||
    fail "$new" "❌ しまめぐり ${new:0:7}: マイグレーションに失敗。今の版 ${current:0:7} のまま"

  if start_app "$new"; then
    save_version "$new" || fail "$new" "⚠️ しまめぐり ${new:0:7}: 動いているが .env を書き換えられない"
    echo "$current" >state/previous
    rm -f state/failed state/announced
    notify "✅ しまめぐり: ${current:0:7} → ${new:0:7} に更新"
    clean_up "$new" "$current"
    return 0
  fi

  compose_at "$new" logs --no-color --tail 30 app
  if start_app "$current"; then
    fail "$new" "❌ しまめぐり ${new:0:7}: 起動に失敗。前の版 ${current:0:7} に戻した"
  fi
  fail "$new" "🚨 しまめぐり ${new:0:7}: 起動に失敗し、前の版 ${current:0:7} にも戻せない。止まっている可能性あり"
}

rollback() {
  local previous
  previous=$(cat state/previous 2>/dev/null)
  is_version "$previous" && [ "$previous" != "$current" ] || { log "戻す先の版が分からない"; return 1; }
  # 先に記録し、次の自動更新で元の版に戻らないようにする。
  echo "$current" >state/failed
  if ! start_app "$previous" || ! save_version "$previous"; then
    notify "🚨 しまめぐり: 前の版 ${previous:0:7} に戻せない"
    return 1
  fi
  notify "↩️ しまめぐり: ${current:0:7} → ${previous:0:7} に戻した"
}

mkdir -p state backups
# 前の処理が終わっていなければ始めない。
exec 9>state/lock
flock -n 9 || { log "別の更新が動いている"; exit 0; }

current=$(read_env IMAGE_TAG)
is_version "$current" || { log ".env の IMAGE_TAG が正しくない"; exit 1; }

case "${1:-update}" in
  update) update ;;
  rollback) rollback ;;
  test-notify) notify "🔔 しまめぐり: 通知のテスト(今の版 ${current:0:7})" ;;
  *) log "使い方: update.sh [rollback|test-notify]"; exit 2 ;;
esac
