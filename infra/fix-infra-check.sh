#!/usr/bin/env bash
# One-time repair of the infra check (2026-12-22). It had been red since the
# move to the Aweborn AWS account for two reasons:
#   1. Termination protection was off on the stacks recreated in that account.
#   2. The check's role could only see four stacks, so it reported the newer
#      ones (mail, staff, ops, assets) as "not deployed yet".
# This shows what will change, asks once, then: turns termination protection
# on for every Aweborn stack that exists, and applies infra/cloudformation-ci.yml
# (the role gains the same read-and-preview actions on the four newer stacks,
# and may read the settings, never the contents, of every aweborn- bucket).
# Nothing else is touched. Safe to run again.
#   AWS_PROFILE=aweborn infra/fix-infra-check.sh
set -euo pipefail
cd "$(dirname "$0")/.."
STACKS=(aweborn-website aweborn-vps aweborn-backups aweborn-ci aweborn-mail aweborn-staff aweborn-ops aweborn-assets)

echo "Account: $(aws sts get-caller-identity --query Account --output text)"
echo
echo "== Termination protection now"
for s in "${STACKS[@]}"; do
  tp="$(aws cloudformation describe-stacks --stack-name "$s" --query 'Stacks[0].EnableTerminationProtection' --output text 2>/dev/null || echo "no such stack")"
  printf '  %-18s %s\n' "$s" "$tp"
done
echo
echo "== What applying infra/cloudformation-ci.yml would change (preview, not applied)"
infra/cfn-preview.sh aweborn-ci || true
echo
read -r -p 'Type "apply" to turn protection on everywhere and apply the role change: ' ok
[[ "$ok" == apply ]] || { echo "Nothing changed."; exit 0; }

for s in "${STACKS[@]}"; do
  if aws cloudformation describe-stacks --stack-name "$s" >/dev/null 2>&1; then
    aws cloudformation update-termination-protection --enable-termination-protection --stack-name "$s" >/dev/null
    echo "protected: $s"
  fi
done
aws cloudformation deploy --stack-name aweborn-ci --template-file infra/cloudformation-ci.yml \
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset
echo
echo "Done. Re-run the check:  gh workflow run infra.yml   (or wait for the next push)"
