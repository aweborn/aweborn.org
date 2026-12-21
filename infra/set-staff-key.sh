#!/usr/bin/env bash
# Give one agent role its mail key, without the key ever being shown or stored on this Mac.
# Run from your Mac after `aws login`, with the Paperclip dashboard open.
#
#   infra/set-staff-key.sh chief-of-staff
#
# It creates an access key for the IAM user aweborn-staff-<role>, then puts each half on the
# clipboard in turn for you to paste into Paperclip (Settings → Secrets → New secret), clears
# the clipboard, and deletes the role's older keys. To rotate a key, run it again.
set -euo pipefail
role="${1:?usage: infra/set-staff-key.sh <role>   e.g. chief-of-staff}"
user="aweborn-staff-$role"
upper="$(printf %s "$role" | tr 'a-z-' 'A-Z_')"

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
aws iam get-user --user-name "$user" >/dev/null || { echo "No IAM user $user. Deploy the stack first: infra/deploy-staff.sh" >&2; exit 1; }
old="$(aws iam list-access-keys --user-name "$user" --query 'AccessKeyMetadata[].AccessKeyId' --output text)"
if [[ "$(wc -w <<<"$old")" -ge 2 ]]; then echo "$user already has two keys; delete one in the IAM console first." >&2; exit 1; fi
creds="$(aws iam create-access-key --user-name "$user" --query '[AccessKey.AccessKeyId,AccessKey.SecretAccessKey]' --output text)"
id="${creds%%$'\t'*}"; secret="${creds#*$'\t'}"; unset creds
trap 'printf "" | pbcopy' EXIT

printf %s "$id" | pbcopy
echo "1/2  The key ID is on your clipboard."
echo "     Paperclip → Settings → Secrets → New secret, name: STAFF_MAIL_KEY_ID_$upper, paste, save."
read -r -p "     Press Enter when saved. "
printf %s "$secret" | pbcopy; unset secret
echo "2/2  The secret key is on your clipboard."
echo "     New secret, name: STAFF_MAIL_SECRET_$upper, paste, save."
read -r -p "     Press Enter when saved. "
printf "" | pbcopy
for k in $old; do aws iam delete-access-key --user-name "$user" --access-key-id "$k"; echo "Deleted the older key ${k:0:8}…"; done
echo "Done. The clipboard is cleared. Tell Claude, or give both secrets to the agent yourself:"
echo "  agent → Secrets & variables: AWS_ACCESS_KEY_ID = STAFF_MAIL_KEY_ID_$upper, AWS_SECRET_ACCESS_KEY = STAFF_MAIL_SECRET_$upper, STAFF_MAIL_ROLE = $role"
