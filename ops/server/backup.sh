#!/usr/bin/env bash
# Nightly backup of the operations server to S3, encrypted before it leaves.
# Run by aweborn-backup.service as the user aweborn. By hand:  ops/server/backup.sh
#
# One archive holds everything a rebuilt machine needs (Alex, 2026-12-22:
# "Perform the second"): a fresh database dump, Paperclip's secrets key and
# settings, and the Drive and calendar sign-ins. It is encrypted with `age` to a
# public key; the private half is only in Alex's ~/keys, so this machine can
# make backups and cannot read them. Its AWS key can only add objects under
# s3://<bucket>/ops/, not read, list or delete.
#
# Set up once from Alex's Mac with infra/set-ops-backup-key.sh.
# Restore: infra/restore-ops.sh (Mac) -> ops/server/restore.sh (here).
set -euo pipefail
umask 077
export PATH="$HOME/.local/bin:/usr/local/bin:${PATH:-/usr/bin:/bin}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
CONF="${AWEBORN_BACKUP_CONF:-$HOME/.config/aweborn-backup}"
INST="$HOME/.paperclip/instances/default"
[[ -f "$CONF/recipient.pub" ]] || { echo "backup: not set up ($CONF/recipient.pub missing). Run infra/set-ops-backup-key.sh on Alex's Mac." >&2; exit 1; }

work="$(mktemp -d /dev/shm/aweborn-backup.XXXXXX)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/db" "$work/meta" "$work/instance" "$work/config"

# 1. A fresh dump, made by Paperclip itself (the server must be running).
paperclipai db:backup --dir "$work/db" >/dev/null
ls "$work"/db/*.sql.gz >/dev/null

# 2. What the dump does not hold.
cp -a "$INST/secrets" "$work/instance/"
for f in config.json .env; do [[ -f "$INST/$f" ]] && cp -a "$INST/$f" "$work/instance/"; done
for d in rclone aweborn; do [[ -d "$HOME/.config/$d" ]] && cp -a "$HOME/.config/$d" "$work/config/"; done
paperclipai --version 2>/dev/null | tail -1 > "$work/meta/paperclip-version.txt" || true
(tailscale ip -4 2>/dev/null | head -1 || true) > "$work/meta/tailnet-ip.txt"
date -u +%Y-%m-%dT%H:%M:%SZ > "$work/meta/made-at.txt"

# 3. Encrypt and send. Nothing unencrypted leaves /dev/shm (memory, not disk).
name="paperclip-$(date -u +%Y%m%d-%H%M%S).tar.gz.age"
if [[ -n "${AWEBORN_BACKUP_LOCAL_FILE:-}" ]]; then        # for testing without AWS
  tar -C "$work" -cz db meta instance config | age -R "$CONF/recipient.pub" > "$AWEBORN_BACKUP_LOCAL_FILE"
  echo "backup: wrote $AWEBORN_BACKUP_LOCAL_FILE"
else
  set -a; . "$CONF/env"; set +a          # AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_DEFAULT_REGION, BACKUP_BUCKET
  key="ops/paperclip/$(date -u +%Y)/$name"
  tar -C "$work" -cz db meta instance config | age -R "$CONF/recipient.pub" \
    | aws s3 cp - "s3://$BACKUP_BUCKET/$key" --only-show-errors
  echo "backup: s3://$BACKUP_BUCKET/$key"
  # Report it. The alarm aweborn-ops-backup-missing (infra/cloudformation-backups.yml)
  # emails Alex when 26 hours pass without this. Not being able to report is not a
  # failed backup.
  aws cloudwatch put-metric-data --namespace Aweborn/Ops --metric-name BackupSucceeded --value 1 \
    || echo "backup: could not report this backup to CloudWatch (the backup itself is in S3)" >&2
fi

# 4. The older copy to Drive stays until the S3 one has been restored from in a test.
if [[ -z "${AWEBORN_BACKUP_LOCAL_FILE:-}" && -x "$(dirname "$0")/backup-to-drive.sh" ]]; then
  "$(dirname "$0")/backup-to-drive.sh" || echo "backup: the Drive copy failed (the S3 copy above succeeded)" >&2
fi
