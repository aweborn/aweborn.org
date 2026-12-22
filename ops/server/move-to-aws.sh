#!/usr/bin/env bash
# Moves Paperclip from the old machine to the new one. Run once, on the OLD
# machine, as the user that runs Paperclip (aweborn):
#
#   ops/server/move-to-aws.sh check aweborn@aweborn-ops-aws    # changes nothing
#   ops/server/move-to-aws.sh send  aweborn@aweborn-ops-aws    # the cutover
#
# What "send" does:
#   1. Stops Paperclip here, so no agent runs on two machines.
#   2. Takes one more database dump (a second way back; it travels with the rest).
#   3. Streams three folders to the new machine over SSH on the Tailnet:
#        ~/.paperclip/instances/default   the database, secrets/master.key, stored files, settings
#        ~/.config/rclone                 the two Drive sign-ins
#        ~/.config/aweborn                the calendar sign-in
#      Nothing is written anywhere in between, and nothing here is deleted.
#   4. On the new machine ("receive"): sets the empty install aside, unpacks,
#      points the settings at the new Tailnet address, starts the Drive mounts,
#      the nightly backup timer and Paperclip, and checks its health.
#
# The database travels as its files, not as a dump: both machines must run the
# same Paperclip version on the same kind of processor, which "check" verifies.
#
# The way back, any time before the old machine is wiped:
#   new machine:  paperclipai service stop
#   old machine:  systemctl --user enable paperclipai.service && paperclipai service start
# Retiring the old machine is a separate, later step: docs/operations/paperclip-to-aws.md.
set -euo pipefail
INST=".paperclip/instances/default"
REPO=/srv/aweborn/aweborn.org
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export PATH="$HOME/.local/bin:$PATH"
say() { printf '\n== %s\n' "$*"; }
die() { echo "STOP: $*" >&2; exit 1; }
# Version number and processor only: the rest of the version line says which
# channel installed it ("latest" at home, "pinned" on AWS), which does not matter.
fingerprint() { echo "$(paperclipai --version 2>/dev/null | tail -1 | awk '{print $1}') $(uname -m)"; }

mode="${1:-}"; target="${2:-}"

case "$mode" in
check|send)
  [[ -n "$target" ]] || die "usage: $0 $mode user@new-machine"
  [[ -d "$HOME/$INST" ]] || die "no Paperclip instance at ~/$INST"
  say "this machine: $(fingerprint)"
  # Both machines must run the same copy of this script.
  ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$target" "git -C $REPO pull -q" \
    || die "cannot reach $target over SSH, or cannot update the repository at $REPO there"
  theirs="$(ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$target" "bash $REPO/ops/server/move-to-aws.sh fingerprint")" \
    || die "cannot reach $target over SSH, or the repository is not at $REPO there"
  say "new machine:  $theirs"
  [[ "$(fingerprint)" == "$theirs" ]] || die "versions or processors differ; the database files would not be readable"
  for d in .config/rclone .config/aweborn; do [[ -d "$HOME/$d" ]] || die "missing ~/$d"; done
  du -sh "$HOME/$INST" "$HOME/.config/rclone" "$HOME/.config/aweborn" 2>/dev/null
  if [[ "$mode" == check ]]; then echo; echo "Check passed. Nothing was changed."; exit 0; fi

  say "1/3 stopping Paperclip and the backup timer here"
  systemctl --user stop aweborn-backup.timer 2>/dev/null || true
  paperclipai db:backup --dir "$HOME/$INST/data/backups" || die "the final dump failed; Paperclip is still running here"
  paperclipai service stop
  for _ in $(seq 1 30); do [[ -f "$HOME/$INST/db/postmaster.pid" ]] || break; sleep 1; done
  [[ ! -f "$HOME/$INST/db/postmaster.pid" ]] || die "the database is still running; nothing was sent. Start again with: paperclipai service start"

  say "2/3 sending to $target"
  old_ip="$(tailscale ip -4 2>/dev/null | head -1 || true)"
  tar -C "$HOME" -cz --exclude="$INST/logs" --exclude="$INST/runtime-info.json" \
      "$INST" .config/rclone .config/aweborn \
    | ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$target" "bash $REPO/ops/server/move-to-aws.sh receive '$old_ip'" \
    || die "the new machine did not finish. Paperclip is stopped on BOTH. To go back: paperclipai service start (here)"

  # Not just stopped: a restart of this machine must not bring Paperclip back
  # while it also runs on the new one. To go back: enable and start it again.
  systemctl --user disable paperclipai.service aweborn-backup.timer 2>/dev/null || true

  say "3/3 done"
  echo "Paperclip is now running on $target and is stopped here."
  echo "This machine still holds everything. Do not start Paperclip here again unless going back."
  ;;

fingerprint)
  fingerprint
  ;;

receive)
  # Runs on the NEW machine, reading the archive from standard input.
  old_ip="${2:-}"
  umask 077
  paperclipai service stop || true
  systemctl --user stop aweborn-drive.service aweborn-ops-write.service 2>/dev/null || true
  for _ in $(seq 1 30); do [[ -f "$HOME/$INST/db/postmaster.pid" ]] || break; sleep 1; done
  stamp="$(date +%Y%m%d-%H%M%S)"
  [[ -d "$HOME/$INST" ]] && mv "$HOME/$INST" "$HOME/$INST.fresh-$stamp"
  mkdir -p "$HOME/.config"
  tar -C "$HOME" -xz
  [[ -f "$HOME/$INST/secrets/master.key" ]] || die "the archive held no secrets/master.key"

  # The settings name the old machine's Tailnet address; point them at this one.
  new_ip="$(tailscale ip -4 | head -1)"
  cfg="$HOME/$INST/config.json"
  if [[ -n "$old_ip" && -f "$cfg" ]]; then
    cp "$cfg" "$cfg.before-move"
    jq --arg o "$old_ip" --arg n "$new_ip" 'walk(if type == "string" then gsub($o; $n) else . end)' "$cfg.before-move" > "$cfg"
  fi
  self="$(tailscale status --json | jq -r '.Self.HostName')"
  fqdn="$(tailscale status --json | jq -r '.Self.DNSName' | sed 's/\.$//')"
  paperclipai allowed-hostname "$self" || true
  paperclipai allowed-hostname "$fqdn" || true

  systemctl --user daemon-reload
  systemctl --user enable --now aweborn-drive.service aweborn-ops-write.service aweborn-backup.timer
  paperclipai service start
  ok=""
  for _ in $(seq 1 60); do
    if curl -fsS "http://$new_ip:3100/api/health" >/dev/null 2>&1; then ok=1; break; fi
    sleep 2
  done
  [[ -n "$ok" ]] || die "Paperclip did not answer on http://$new_ip:3100/api/health; see: paperclipai service logs"
  echo "health: $(curl -fsS "http://$new_ip:3100/api/health")"
  ls /srv/aweborn/drive >/dev/null 2>&1 && echo "Drive (read): ok" || echo "Drive (read): NOT mounted"
  ls /srv/aweborn/ops-write >/dev/null 2>&1 && echo "Drive (write): ok" || echo "Drive (write): NOT mounted"
  systemctl --user list-timers --no-pager | grep aweborn-backup || echo "backup timer: NOT listed"
  ;;

*)
  sed -n '2,29p' "$0"; exit 1
  ;;
esac
