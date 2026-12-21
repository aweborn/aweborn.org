#!/usr/bin/env bash
# Create or update the aweborn-staff stack (infra/cloudformation-staff.yml):
# one mailbox and one IAM user per agent role. Run from your Mac after `aws login`.
#
#   infra/cfn-preview.sh aweborn-staff     # read the change first (once the stack exists)
#   infra/deploy-staff.sh
#
# The directors' addresses are private, so they come from ~/keys, not the repo:
#   ~/keys/AWEBORN_BOARD_RECIPIENTS.txt    one line, comma-separated, no spaces
# Who the staff mailboxes accept mail FROM is the same list, unless this file exists:
#   ~/keys/AWEBORN_STAFF_INBOUND_ALLOWLIST.txt
set -euo pipefail
cd "$(dirname "$0")/.."
KEYS="${AWEBORN_KEYS_DIR:-$HOME/keys}"
file="$KEYS/AWEBORN_BOARD_RECIPIENTS.txt"
[[ -s "$file" ]] || { echo "Missing $file (the directors' addresses, comma-separated)" >&2; exit 1; }
board="$(tr -d ' \n\r' < "$file")"
allow="$board"
[[ -s "$KEYS/AWEBORN_STAFF_INBOUND_ALLOWLIST.txt" ]] && allow="$(tr -d ' \n\r' < "$KEYS/AWEBORN_STAFF_INBOUND_ALLOWLIST.txt")"
out() { aws cloudformation describe-stacks --stack-name aweborn-mail \
  --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
bucket="$(out InboundBucket)"; fn="$(out ForwarderFunction)"
[[ -n "$bucket" && -n "$fn" ]] || { echo "Could not read the aweborn-mail stack's outputs" >&2; exit 1; }

aws cloudformation deploy --stack-name aweborn-staff \
  --template-file infra/cloudformation-staff.yml --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides BoardRecipients="$board" InboundAllowlist="$allow" ForwardBucket="$bucket" ForwarderFunction="$fn"
aws cloudformation update-termination-protection --enable-termination-protection --stack-name aweborn-staff >/dev/null
echo "aweborn-staff is deployed. Mailboxes:"
aws iam list-users --path-prefix /staff/ --query 'Users[].UserName' --output text | tr '\t' '\n' | sed 's/^aweborn-staff-/  /; s/$/@aweborn.org/'
