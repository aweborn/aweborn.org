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
# Anyone else the chief of staff may write TO, on top of the directors (optional):
#   ~/keys/AWEBORN_CHIEF_OF_STAFF_EXTRA_RECIPIENTS.txt
set -euo pipefail
cd "$(dirname "$0")/.."

# Right account, right region, or stop before touching anything.
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1
WANT_ACCOUNT=285037497167   # Aweborn's own AWS account (HANDOFF.md → Infrastructure stacks)
who="$(aws sts get-caller-identity --query '[Account,Arn]' --output text 2>/dev/null)" \
  || { echo "Not signed in to AWS. Run: aws login" >&2; exit 1; }
acct="${who%%$'\t'*}"
if [[ "$acct" != "$WANT_ACCOUNT" ]]; then
  echo "Wrong AWS account: signed in to $acct, but Aweborn's is $WANT_ACCOUNT. Nothing was changed." >&2
  echo "Sign in to Aweborn's account (aws login) and run this again." >&2; exit 1
fi
echo "Signed in to Aweborn's account $acct as ${who#*$'\t'} (region $AWS_REGION)."
KEYS="${AWEBORN_KEYS_DIR:-$HOME/keys}"
file="$KEYS/AWEBORN_BOARD_RECIPIENTS.txt"
[[ -s "$file" ]] || { echo "Missing $file (the directors' addresses, comma-separated)" >&2; exit 1; }
board="$(tr -d ' \n\r' < "$file")"
# Others the chief of staff may write to, besides the directors (optional, same format).
send="$board"
[[ -s "$KEYS/AWEBORN_CHIEF_OF_STAFF_EXTRA_RECIPIENTS.txt" ]] && send="$board,$(tr -d ' \n\r' < "$KEYS/AWEBORN_CHIEF_OF_STAFF_EXTRA_RECIPIENTS.txt")"
allow="$board"
[[ -s "$KEYS/AWEBORN_STAFF_INBOUND_ALLOWLIST.txt" ]] && allow="$(tr -d ' \n\r' < "$KEYS/AWEBORN_STAFF_INBOUND_ALLOWLIST.txt")"
out() { aws cloudformation describe-stacks --stack-name aweborn-mail \
  --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
bucket="$(out InboundBucket)"; fn="$(out ForwarderFunction)"
[[ -n "$bucket" && -n "$fn" ]] || { echo "Could not read the aweborn-mail stack's outputs" >&2; exit 1; }

aws cloudformation deploy --stack-name aweborn-staff \
  --template-file infra/cloudformation-staff.yml --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides BoardRecipients="$send" InboundAllowlist="$allow" ForwardBucket="$bucket" ForwarderFunction="$fn"
aws cloudformation update-termination-protection --enable-termination-protection --stack-name aweborn-staff >/dev/null
echo "aweborn-staff is deployed. Mailboxes:"
aws iam list-users --path-prefix /staff/ --query 'Users[].UserName' --output text | tr '\t' '\n' | sed 's/^aweborn-staff-/  /; s/$/@aweborn.org/'
