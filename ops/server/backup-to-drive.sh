#!/usr/bin/env bash
# Copies Paperclip's newest database backup into Drive, aweborn/ops/backups/paperclip/,
# and trashes copies there older than 30 days. Run nightly by aweborn-backup.timer.
# Paperclip writes its own backups hourly and keeps 7 days of them on the server; this is
# the copy that survives the server.
set -euo pipefail
dir="${PAPERCLIP_DB_BACKUP_DIR:-$HOME/.paperclip/instances/default/data/backups}"
latest="$(find "$dir" -maxdepth 1 -type f -printf '%T@ %f\n' | sort -rn | head -1 | cut -d' ' -f2-)"
if [ -z "$latest" ]; then echo "no backup file in $dir" >&2; exit 1; fi
rclone copy "$dir/$latest" aweborn-write:backups/paperclip/
rclone delete aweborn-write:backups/paperclip/ --min-age 30d
echo "copied $latest"
