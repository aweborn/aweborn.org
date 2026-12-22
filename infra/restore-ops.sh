#!/usr/bin/env bash
# Restores the newest (or a named) S3 backup onto an operations server that
# setup-lightsail.sh has finished. Run on Alex's Mac, signed in to AWS:
#
#   AWS_PROFILE=aweborn infra/restore-ops.sh <tailnet-name>           the real thing
#   AWS_PROFILE=aweborn infra/restore-ops.sh <tailnet-name> --test    a quiet test copy
#   ... [s3 key]                                                      a particular backup
#
# The archive is downloaded and streamed straight to the server, still
# encrypted. The private key from ~/keys is placed in the server's memory
# (/dev/shm) for the length of the restore and removed by it. Nothing is
# written to this Mac's disk.
set -euo pipefail
cd "$(dirname "$0")/.."
. infra/ops-common.sh
HOST="${1:?usage: infra/restore-ops.sh <tailnet-name> [--test] [s3-key]}"; shift
MODE=""; [[ "${1:-}" == --test ]] && { MODE=--test; shift; }
KEY_ARG="${1:-}"
need_account
[[ -f "$BACKUP_KEY" ]] || die "missing $BACKUP_KEY; without it the backup cannot be read"
if [[ -z "$MODE" && "$HOST" == aweborn-ops ]]; then
  read -r -p "This REPLACES the company on the live server $HOST with a backup. Type the server's name to go on: " ok
  [[ "$ok" == "$HOST" ]] || die "not confirmed"
fi
key="$KEY_ARG"
[[ -n "$key" ]] || key="$(aws s3api list-objects-v2 --bucket "$BACKUP_BUCKET" --prefix "$BACKUP_PREFIX/" \
  --query 'sort_by(Contents,&LastModified)[-1].Key' --output text)"
[[ -n "$key" && "$key" != None ]] || die "no backup found under s3://$BACKUP_BUCKET/$BACKUP_PREFIX/"
say "restoring s3://$BACKUP_BUCKET/$key onto $HOST ${MODE:+(test copy)}"
tssh "aweborn@$HOST" "git -C $REPO_ON_SERVER pull -q; umask 077; cat > /dev/shm/aweborn-restore-key" < "$BACKUP_KEY"
aws s3 cp "s3://$BACKUP_BUCKET/$key" - | tssh "aweborn@$HOST" "bash $REPO_ON_SERVER/ops/server/restore.sh $MODE"
