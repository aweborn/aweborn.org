#!/usr/bin/env bash
# Copies Paperclip's newest database backup into Drive, aweborn/ops/backups/paperclip/,
# and trashes copies there older than 30 days. Run nightly by aweborn-backup.timer.
# Paperclip writes its own backups hourly and keeps 7 days of them on the server; this is
# the copy that survives the server.
set -euo pipefail
dir="${PAPERCLIP_DB_BACKUP_DIR:-$HOME/.paperclip/instances/default/data/backups}"
# The newest file. No "head -1" in this pipe: head leaves after one line, sort
# then fails writing the rest ("Broken pipe"), and with pipefail that stopped the
# copy whenever the folder's listing was longer than sort could hand over at once
# (2026-12-22: failed in the first S3 run and again at 18:32). awk reads it all.
latest="$(find "$dir" -maxdepth 1 -type f -printf '%T@ %f\n' | sort -rn | awk 'NR == 1 { sub(/^[^ ]+ /, ""); print }')"
if [ -z "$latest" ]; then echo "no backup file in $dir" >&2; exit 1; fi
rclone copy "$dir/$latest" aweborn-write:backups/paperclip/
rclone delete aweborn-write:backups/paperclip/ --min-age 30d
echo "copied $latest"
