#!/usr/bin/env bash
# サーバで動かす DB のバックアップ。暗号化してから、VM の外(クラウド)へ送る。
#
#   backup.sh                 DB を保存する(systemd のタイマーから毎日呼ぶ)
#   backup.sh list            保存してあるものを並べる
#   backup.sh check [名前]    使い捨ての DB に戻してみて、件数を出す。本番には触らない(省略すると最新)
#   backup.sh restore 名前    本番の DB を、保存してあるものに入れ替える
#
# 名前には、list に出るもののほか、手元のファイル(backups/〜.dump など)も使える。
# update.sh と同じフォルダに置き、root で動かす。同じフォルダに次を置く。
#   rclone.conf        保存先につなぐ設定(chmod 600)
#   backup-remote      保存先。例: r2:バケット名
#   backup-recipient   暗号化に使う公開鍵(age1〜)
# 復元に使う秘密鍵(AGE-SECRET-KEY-〜)はサーバに置かない。使うときだけ入力する。
# 古いバックアップは消さない。保存先の側の設定で、期限が来たら消えるようにする。
set -uo pipefail
umask 077
cd "$(dirname "$(readlink -f "$0")")" || exit 1

REPORT_DAY=${REPORT_DAY:-7} # 成功も知らせる曜日(1=月 … 7=日)。通知が来なければ止まっていると分かる。

log() { echo "$*" >&2; }

# update.sh と同じもの。URL は秘密なので、引数にもログにも出さない。
notify() {
  log "通知: $1"
  [ -s discord-webhook ] || { log "discord-webhook が無いので送らない"; return 1; }
  printf 'url = "%s"\n' "$(tr -d '[:space:]' <discord-webhook)" |
    curl -fsS --max-time 10 --retry 2 -o /dev/null -K - \
      -H 'Content-Type: application/json' -d "{\"content\":\"$1\"}" 2>/dev/null ||
    { log "通知を送れなかった"; return 1; }
}

read_setting() { tr -d '[:space:]' 2>/dev/null <"$1"; }

remote() { rclone --config ./rclone.conf --contimeout 15s --retries 3 "$@" </dev/null; }

names() { remote lsf --files-only "$place" | grep -E '^db-[0-9]{8}-[0-9]{6}\.dump\.age$' | sort; }

# 更新や復元と重ならないようにする。
lock() {
  exec 9>state/lock
  flock -w "${LOCK_SECONDS:-900}" 9 || { log "別の処理が終わらない"; return 1; }
}

fail_backup() { notify "❌ しまめぐり: DBのバックアップに失敗($1)"; exit 1; }

backup() {
  local recipient name
  recipient=$(read_setting backup-recipient)
  [[ "$recipient" == age1* ]] || fail_backup "backup-recipient が正しくない"
  [ -n "$place" ] || fail_backup "backup-remote が無い"
  lock || fail_backup "別の処理が終わらない"

  name="db-$(TZ=Asia/Tokyo date +%Y%m%d-%H%M%S).dump.age"
  if ! docker compose exec -T db pg_dump -U app -d shimameguri -Fc </dev/null >"$tmp/dump" ||
    ! docker compose exec -T db pg_restore --list <"$tmp/dump" >/dev/null; then
    fail_backup "DBを書き出せない"
  fi
  age -r "$recipient" -o "$tmp/$name" "$tmp/dump" || fail_backup "暗号化できない"
  remote copyto "$tmp/$name" "$place/$name" || fail_backup "保存先に送れない"
  [ "$(names | tail -n 1)" = "$name" ] || fail_backup "保存先に見当たらない"

  log "保存: $name ($(wc -c <"$tmp/$name" | tr -d ' ') バイト)"
  [ "$(TZ=Asia/Tokyo date +%u)" != "$REPORT_DAY" ] ||
    notify "💾 しまめぐり: DBのバックアップは動いている。最新は $name、保存数は $(names | wc -l | tr -d ' ')" || true
}

# 指定されたものを $tmp/dump に用意する。暗号化されていれば秘密鍵を聞く。
fetch() {
  local name=$1 file=$1 key
  if [ ! -f "$file" ]; then
    [ -n "$place" ] || { log "backup-remote が無い"; return 1; }
    [ -n "$name" ] || name=$(names | tail -n 1)
    [ -n "$name" ] || { log "保存してあるものが無い"; return 1; }
    file="$tmp/fetched.age"
    remote copyto "$place/$name" "$file" && [ -f "$file" ] || { log "取得できない: $name"; return 1; }
  fi
  log "使うもの: $name"
  case "$name" in
    *.age)
      [ ! -t 0 ] || printf '秘密鍵を貼り付けて Enter(画面には出ない): ' >&2
      IFS= read -rs key
      log ""
      age -d -i <(printf '%s\n' "$key") -o "$tmp/dump" "$file" || { log "復号できない"; return 1; }
      ;;
    *) cp -- "$file" "$tmp/dump" ;;
  esac
}

check() {
  fetch "$1" || return 1
  local box=shimameguri-restore-check-$$ image tables table
  image=$(docker compose config --images db) || return 1
  # shellcheck disable=SC2064 # 名前は今の値で決めておく
  trap "docker rm -fv $box >/dev/null 2>&1; rm -rf '$tmp'" EXIT
  docker run -d --name "$box" --network none -e POSTGRES_USER=app -e POSTGRES_DB=shimameguri \
    -e POSTGRES_HOST_AUTH_METHOD=trust "$image" >/dev/null || return 1
  local i
  for i in {1..60}; do
    docker exec "$box" pg_isready -q -h 127.0.0.1 -U app -d shimameguri && break
    [ "$i" -lt 60 ] || { log "確認用の DB が起動しない"; return 1; }
    sleep 1
  done
  docker exec -i "$box" pg_restore -U app -d shimameguri --exit-on-error --single-transaction <"$tmp/dump" ||
    { log "戻せない"; return 1; }
  tables=$(docker exec "$box" psql -U app -d shimameguri -tAc \
    "select format('%I.%I', schemaname, tablename) from pg_tables
     where schemaname not in ('pg_catalog', 'information_schema') order by 1") || return 1
  [ -n "$tables" ] || { log "テーブルが1つも無い"; return 1; }
  while read -r table; do
    echo "$table: $(docker exec "$box" psql -U app -d shimameguri -tAc "select count(*) from $table" </dev/null) 件"
  done <<<"$tables"
  log "戻せることを確かめた"
}

admin_sql() { docker compose exec -T db psql -U app -d postgres -v ON_ERROR_STOP=1 -q "$@" </dev/null; }

restore() {
  [ -n "$1" ] || { log "名前を指定する(backup.sh list で見られる)"; return 2; }
  fetch "$1" || return 1
  local answer
  [ ! -t 0 ] || printf '本番の DB を入れ替えます。続けるなら yes と入力: ' >&2
  IFS= read -r answer
  [ "$answer" = yes ] || { log "やめた"; return 1; }
  lock || return 1

  # 別の名前の DB に最後まで戻せてから入れ替える。途中で失敗しても、今の DB はそのまま残る。
  if ! admin_sql -c 'drop database if exists shimameguri_new' -c 'create database shimameguri_new' ||
    ! docker compose exec -T db pg_restore -U app -d shimameguri_new --exit-on-error --single-transaction <"$tmp/dump"; then
    log "戻せない。本番の DB は変えていない"
    return 1
  fi

  docker compose stop app || return 1
  # 入れ替える前の DB は shimameguri_old として残す(次の復元のときに消える)。
  if ! admin_sql -c 'drop database if exists shimameguri_old with (force)' ||
    ! admin_sql --single-transaction \
      -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'shimameguri'" \
      -c 'alter database shimameguri rename to shimameguri_old' \
      -c 'alter database shimameguri_new rename to shimameguri' >/dev/null; then
    docker compose start app
    log "入れ替えられない。本番の DB は変えていない"
    return 1
  fi
  # 古いバックアップなら、今の版に合わせてマイグレーションを当て直してから起動する。
  if ! docker compose run --rm --no-deps -T migrate </dev/null ||
    ! docker compose up -d --no-deps --wait --wait-timeout 90 app </dev/null; then
    notify "🚨 しまめぐり: DBを戻したが、アプリを起動できない"
    return 1
  fi
  # 通知を送れなくても、復元は成功している。
  notify "↩️ しまめぐり: DBを $(basename -- "$1") に戻した" || true
}

mkdir -p state
place=$(read_setting backup-remote)
place=${place%/}
tmp=$(mktemp -d "$PWD/state/backup.XXXXXX") || exit 1
trap 'rm -rf "$tmp"' EXIT

case "${1:-backup}" in
  backup) backup ;;
  list) names ;;
  check) check "${2:-}" ;;
  restore) restore "${2:-}" ;;
  *) log "使い方: backup.sh [list | check [名前] | restore 名前]"; exit 2 ;;
esac
