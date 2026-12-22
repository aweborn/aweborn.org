#!/usr/bin/env bash
# Sets up (or rotates) the operations server's nightly backup to S3.
# Run on Alex's Mac, signed in to AWS:   AWS_PROFILE=aweborn infra/set-ops-backup-key.sh
#
#   1. Applies the backups stack, which holds the put-only IAM user aweborn-ops-backup.
#   2. Makes the encryption key pair once: the private half stays in ~/keys
#      (AWEBORN_OPS_BACKUP_KEY; it cannot be reissued, so it belongs there and
#      nowhere else), the public half goes to the server.
#   3. Makes a new AWS access key for the user, hands it to the server over SSH
#      without showing or saving it here, and deletes the older key.
#   4. Brings the server in line with the repository (installs age and the AWS
#      command line if missing), installs the backup unit, turns the timer on,
#      and runs one backup now.
set -euo pipefail
cd "$(dirname "$0")/.."
. infra/ops-common.sh
HOST="${1:-aweborn-ops}"
need_account

say "1/4 backups stack"
aws cloudformation deploy --stack-name aweborn-backups --template-file infra/cloudformation-backups.yml \
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset
aws iam get-user --user-name aweborn-ops-backup >/dev/null || die "IAM user aweborn-ops-backup was not created"

say "2/4 encryption key"
if [[ ! -f "$BACKUP_KEY" ]]; then
  mkdir -p "$KEYS_DIR"; chmod 700 "$KEYS_DIR"
  ssh-keygen -q -t ed25519 -N "" -C "aweborn ops backup, made $(date +%Y-%m-%d)" -f "$BACKUP_KEY"
  chmod 600 "$BACKUP_KEY"
  echo "made $BACKUP_KEY (keep it: without it no backup can be read)"
else
  echo "using the existing $BACKUP_KEY"
fi
[[ -f "$BACKUP_KEY.pub" ]] || ssh-keygen -y -f "$BACKUP_KEY" > "$BACKUP_KEY.pub"

say "3/4 a new access key for aweborn-ops-backup, straight to $HOST"
tssh "ubuntu@$HOST" "cd $REPO_ON_SERVER && sudo -u aweborn git pull -q && sudo bash ops/server/setup-lightsail.sh >/tmp/setup-rerun.log 2>&1 || { tail -20 /tmp/setup-rerun.log; exit 1; }; tail -3 /tmp/setup-rerun.log"
old="$(aws iam list-access-keys --user-name aweborn-ops-backup --query 'AccessKeyMetadata[].AccessKeyId' --output text)"
[[ "$(wc -w <<<"$old")" -lt 2 ]] || die "aweborn-ops-backup already has two keys; delete one in the IAM console first"
aws iam create-access-key --user-name aweborn-ops-backup \
    --query '[AccessKey.AccessKeyId,AccessKey.SecretAccessKey]' --output text \
  | { IFS=$'\t' read -r id secret
      printf 'AWS_ACCESS_KEY_ID=%s\nAWS_SECRET_ACCESS_KEY=%s\nAWS_DEFAULT_REGION=%s\nBACKUP_BUCKET=%s\n' "$id" "$secret" "$AWS_REGION" "$BACKUP_BUCKET"
    } \
  | tssh "aweborn@$HOST" 'umask 077; mkdir -p ~/.config/aweborn-backup; cat > ~/.config/aweborn-backup/env'
tssh "aweborn@$HOST" 'umask 077; cat > ~/.config/aweborn-backup/recipient.pub' < "$BACKUP_KEY.pub"
for k in $old; do aws iam delete-access-key --user-name aweborn-ops-backup --access-key-id "$k"; echo "deleted the older key ${k:0:8}…"; done

say "4/4 timer on, and one backup now"
tssh "aweborn@$HOST" 'export XDG_RUNTIME_DIR=/run/user/$(id -u); systemctl --user daemon-reload; systemctl --user enable --now aweborn-backup.timer; sleep 12; '"$REPO_ON_SERVER"'/ops/server/backup.sh'
echo
echo "In the bucket now (newest last):"
aws s3 ls "s3://$BACKUP_BUCKET/$BACKUP_PREFIX/" --recursive | tail -3
echo
echo "Done. Next: infra/test-ops-rebuild.sh proves this backup restores."
