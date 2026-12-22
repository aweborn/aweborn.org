#!/usr/bin/env bash
# Brings a backup made by ops/server/backup.sh back onto THIS machine.
# Run as the user aweborn, on a machine that setup-lightsail.sh has finished
# (an empty Paperclip, running). Normally started by infra/restore-ops.sh on
# Alex's Mac, which streams the encrypted archive to standard input and puts
# the private key in memory first:
#
#   ... | ops/server/restore.sh            the real thing: this machine becomes the company
#   ... | ops/server/restore.sh --test     a TEST copy: every agent paused, every routine off,
#                                          no Drive mounts, no backup timer, sign-ins not installed
#
# What it does: decrypts into memory, stops Paperclip, puts back the secrets key
# and (real mode) the Drive and calendar sign-ins, empties the database and
# loads the dump with Paperclip's own restore function, starts Paperclip, checks it.
# The machine's own config.json is kept: port, hostnames and address belong to the machine.
set -euo pipefail
umask 077
export PATH="$HOME/.local/bin:/usr/local/bin:${PATH:-/usr/bin:/bin}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
TEST=""; [[ "${1:-}" == --test ]] && TEST=1
HERE="$(cd "$(dirname "$0")" && pwd)"
INST="$HOME/.paperclip/instances/default"
KEY="${AWEBORN_RESTORE_KEY:-/dev/shm/aweborn-restore-key}"
PORT="${PGPORT:-54329}"
say() { printf '\n== %s\n' "$*"; }
die() { echo "STOP: $*" >&2; exit 1; }
svc() { [[ -n "${AWEBORN_RESTORE_NO_SERVICE:-}" ]] || "$@"; }      # sandbox tests have no systemd

[[ -f "$KEY" ]] || die "no private key at $KEY"
[[ -d "$INST" ]] || die "no Paperclip instance at $INST; run setup-lightsail.sh first"
PAYLOAD="${PAPERCLIP_PAYLOAD:-$(paperclipai --version 2>/dev/null | sed -n 's/.*payload \([^)]*\)).*/\1/p' | tail -1)}"
[[ -d "$PAYLOAD" ]] || PAYLOAD="$HOME/.paperclip/cli"
PG_CTL="$(find -L "$PAYLOAD" -path '*@embedded-postgres/*/native/bin/pg_ctl' -print -quit)"
[[ -x "$PG_CTL" ]] || die "cannot find the built-in database's pg_ctl under $PAYLOAD"
pgtool() { PGPORT="$PORT" node "$HERE/pgtool.mjs" "$PAYLOAD" "$@"; }

work="$(mktemp -d /dev/shm/aweborn-restore.XXXXXX)"
trap 'rm -rf "$work"; rm -f "$KEY"' EXIT

say "1/5 decrypting the archive (into memory)"
age -d -i "$KEY" | tar -C "$work" -xz
dump="$(ls "$work"/db/*.sql.gz | head -1)"
[[ -f "$dump" ]] || die "the archive holds no database dump"
[[ -f "$work/instance/secrets/master.key" ]] || die "the archive holds no secrets/master.key"
echo "made: $(cat "$work/meta/made-at.txt" 2>/dev/null)   by: $(cat "$work/meta/paperclip-version.txt" 2>/dev/null)"
for d in rclone aweborn; do [[ -d "$work/config/$d" ]] && echo "holds: config/$d" || echo "MISSING from the archive: config/$d"; done

say "2/5 stopping Paperclip"
svc paperclipai service stop || true
svc systemctl --user stop aweborn-drive.service aweborn-ops-write.service 2>/dev/null || true
for _ in $(seq 1 30); do [[ -f "$INST/db/postmaster.pid" ]] || break; sleep 1; done
[[ ! -f "$INST/db/postmaster.pid" ]] || die "the database is still running"

say "3/5 secrets${TEST:+ (test: sign-ins checked above, not installed)}"
stamp="$(date +%Y%m%d-%H%M%S)"
[[ -d "$INST/secrets" ]] && mv "$INST/secrets" "$INST/secrets.before-restore-$stamp"
cp -a "$work/instance/secrets" "$INST/secrets"
if [[ -f "$work/instance/.env" ]]; then
  [[ -f "$INST/.env" ]] && cp -a "$INST/.env" "$INST/.env.before-restore-$stamp"
  cp -a "$work/instance/.env" "$INST/.env"
fi
if [[ -z "$TEST" ]]; then
  mkdir -p "$HOME/.config"
  for d in rclone aweborn; do
    [[ -d "$work/config/$d" ]] || continue
    [[ -d "$HOME/.config/$d" ]] && mv "$HOME/.config/$d" "$HOME/.config/$d.before-restore-$stamp"
    cp -a "$work/config/$d" "$HOME/.config/$d"
  done
fi

say "4/5 database: empty it, load the dump"
"$PG_CTL" -D "$INST/db" -o "-p $PORT -c max_locks_per_transaction=2048" -w -l "$work/pg.log" start >/dev/null \
  || { cat "$work/pg.log" >&2; die "the built-in database did not start"; }
stop_pg() { "$PG_CTL" -D "$INST/db" -w stop >/dev/null 2>&1 || true; }
trap 'stop_pg; rm -rf "$work"; rm -f "$KEY"' EXIT
pgtool recreate
pgtool restore "$dump"
[[ -n "$TEST" ]] && pgtool quiet
echo "restored: $(pgtool counts)"
stop_pg
trap 'rm -rf "$work"; rm -f "$KEY"' EXIT

say "5/5 starting Paperclip"
if [[ -z "$TEST" ]]; then
  svc systemctl --user daemon-reload
  svc systemctl --user enable --now aweborn-drive.service aweborn-ops-write.service aweborn-backup.timer
fi
svc paperclipai service start
if [[ -z "${AWEBORN_RESTORE_NO_SERVICE:-}" ]]; then
  ip="$(tailscale ip -4 | head -1)"; ok=""
  for _ in $(seq 1 60); do curl -fsS "http://$ip:3100/api/health" >/dev/null 2>&1 && { ok=1; break; }; sleep 2; done
  [[ -n "$ok" ]] || die "Paperclip did not answer on http://$ip:3100/api/health; see: paperclipai service logs"
  echo "health: $(curl -fsS "http://$ip:3100/api/health" | head -c 300)"
  echo "after start: $(pgtool counts)"
fi
echo
echo "RESTORE-OK${TEST:+ (test copy: agents paused, routines off)}"
