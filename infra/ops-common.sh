# Shared by the infra/*ops* scripts that run on Alex's Mac. Sourced, not run.
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1
WANT_ACCOUNT=285037497167            # Aweborn's own AWS account (HANDOFF.md -> Infrastructure stacks)
KEYS_DIR="${AWEBORN_KEYS_DIR:-$HOME/keys}"
BACKUP_KEY="$KEYS_DIR/AWEBORN_OPS_BACKUP_KEY"          # private half; the .pub beside it is the recipient
BACKUP_BUCKET="aweborn-backups-$WANT_ACCOUNT"
BACKUP_PREFIX="ops/paperclip"
REPO_ON_SERVER=/srv/aweborn/aweborn.org
say() { printf '\n\033[1;35m## %s\033[0m\n' "$*"; }
die() { echo "STOP: $*" >&2; exit 1; }
need_account() {
  local acct; acct="$(aws sts get-caller-identity --query Account --output text 2>/dev/null)" \
    || die "not signed in to AWS (aws sso login --profile aweborn, and AWS_PROFILE=aweborn)"
  [[ "$acct" == "$WANT_ACCOUNT" ]] || die "wrong AWS account: $acct, expected Aweborn's $WANT_ACCOUNT. Nothing was changed."
}
# ssh to a machine on the Tailnet. Tailscale SSH: no key files, and the
# connection is already authenticated machine to machine by the Tailnet, so
# the SSH host key adds nothing here; a rebuilt machine has a new one every
# time and must not be refused for it.
tssh() { ssh -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR "$@"; }
