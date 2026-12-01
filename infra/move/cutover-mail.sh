#!/usr/bin/env bash
# AWS move (docs/aws-move.md, step 4): move mail to the Aweborn account.
# Needs SES production access there (checked first). No outage expected:
#   1. update the mail stack (sender + forwarder may use the configuration set)
#   2. new sender key -> ~/keys + VPS (old account's key files kept as *.old-account.txt)
#   3. send a real test message with that key, as hello@aweborn.org
#   4. after a typed confirmation: the new account starts receiving hello@/privacy@,
#      then the old account stops (new first, so nothing is lost in between)
#
# Undo: copy the two *.old-account.txt key files back and run
#   infra/set-secret.sh push AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
# and swap the two set-active-receipt-rule-set calls below.
#
# Profiles: "aweborn" = new account (SSO), "default" = old account.
set -euo pipefail
cd "$(dirname "$0")/../.."
NEW=aweborn; OLD=default; R=us-east-1
KEYS="${AWEBORN_KEYS_DIR:-$HOME/keys}"
say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
die() { echo "ERROR: $*" >&2; exit 1; }
[[ $(aws sts get-caller-identity --profile $NEW --query Account --output text) == 285037497167 ]] || die "profile $NEW isn't signed in (aws sso login --profile aweborn)"
[[ $(aws sts get-caller-identity --profile $OLD --query Account --output text) == 111551045759 ]] || die "profile $OLD isn't signed in (aws login)"
tailscale status >/dev/null 2>&1 || die "Tailscale is down on this Mac (tailscale up)"

prod=$(aws sesv2 get-account --profile $NEW --region $R --query ProductionAccessEnabled --output text)
quota=$(aws sesv2 get-account --profile $NEW --region $R --query SendQuota.Max24HourSend --output text)
echo "New account SES: production=$prod, daily quota=$quota"
[[ $prod == True || $prod == true ]] || die "SES production access isn't on in the new account yet"

say "1. Mail stack: let the sender and the forwarder use the configuration set"
aws cloudformation deploy --profile $NEW --stack-name aweborn-mail --template-file infra/cloudformation-mail.yml \
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset

say "2. New sender key -> ~/keys and the VPS (sync-service restarts, ~30 s)"
for n in AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; do
  f="$KEYS/AWEBORN_$n.txt"; b="$KEYS/AWEBORN_$n.old-account.txt"
  [[ -e $b ]] || cp -p "$f" "$b"
done
if [[ $(aws iam list-access-keys --profile $NEW --user-name aweborn-mail-sender --query 'length(AccessKeyMetadata)' --output text) == 0 ]]; then
  AWS_PROFILE=$NEW infra/set-secret.sh ses
else
  echo "  the new account's sender already has a key: pushing the one in ~/keys"
  infra/set-secret.sh push AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
fi

say "3. Test send with the new sender key, as hello@aweborn.org"
TO=$(cat "$KEYS/AWEBORN_MAIL_FORWARD_TO.txt")
send() { ( unset AWS_PROFILE
  AWS_ACCESS_KEY_ID=$(cat "$KEYS/AWEBORN_AWS_ACCESS_KEY_ID.txt") AWS_SECRET_ACCESS_KEY=$(cat "$KEYS/AWEBORN_AWS_SECRET_ACCESS_KEY.txt") \
  aws sesv2 send-email --region $R --from-email-address "Aweborn <hello@aweborn.org>" --destination "ToAddresses=$TO" \
    --content '{"Simple":{"Subject":{"Data":"Aweborn mail now sends from the Aweborn AWS account"},"Body":{"Text":{"Data":"Test from infra/move/cutover-mail.sh. If you can read this, sign-in codes are being sent from account 285037497167."}}}}' \
    --query MessageId --output text ); }
ok=""; for i in 1 2 3 4; do sleep 10; if id=$(send 2>"$KEYS/.mailtest.err"); then ok=1; break; fi; done   # new IAM keys take a few seconds
[[ -n $ok ]] || { cat "$KEYS/.mailtest.err"; rm -f "$KEYS/.mailtest.err"; die "test send failed (sign-in codes are affected: undo with the header's steps, or tell Claude)"; }
rm -f "$KEYS/.mailtest.err"; echo "  sent (message $id). Check your inbox."

say "4. Receiving hello@ / privacy@"
read -r -p "Switch receiving to the new account? Type 'switch': " a; [[ $a == switch ]] || { echo "Sending is moved; receiving left on the old account."; exit 0; }
aws ses set-active-receipt-rule-set --profile $NEW --region $R --rule-set-name aweborn-inbound
aws ses set-active-receipt-rule-set --profile $OLD --region $R
echo "  new: $(aws ses describe-active-receipt-rule-set --profile $NEW --region $R --query Metadata.Name --output text)"
echo "  old: $(aws ses describe-active-receipt-rule-set --profile $OLD --region $R --query Metadata.Name --output text)   (None = off)"

echo
echo "Now test for real:"
echo "  1. From another address, email hello@aweborn.org: it should reach your inbox within a minute."
echo "  2. On aweborn.org, ask for a sign-in code: it should arrive as usual."
