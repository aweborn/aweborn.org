#!/usr/bin/env bash
# Creates or updates the outer net on the GPU box's spend (stack
# aweborn-gpu-budget, infra/cloudformation-gpu-budget.yml): an AWS budget that
# stops the box and locks its keeper once the month's EC2 spend passes the limit.
# The exact cap is the box's own count (server/gpu-worker/README.md).
#
#   AWS_PROFILE=aweborn infra/create-gpu-budget.sh
#   MONTHLY_USD=80 NOTIFY_EMAIL=someone@aweborn.org infra/create-gpu-budget.sh
#
# Run 2026-12-28: the stack exists; run again to change the limit or the address.
set -euo pipefail
cd "$(dirname "$0")/.."
. infra/ops-common.sh

STACK=aweborn-gpu-budget
TPL=infra/cloudformation-gpu-budget.yml
USD="${MONTHLY_USD:-60}"
EMAIL="${NOTIFY_EMAIL:-hello@aweborn.org}"

need_account
ID="$(aws cloudformation describe-stacks --stack-name aweborn-gpu --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" --output text 2>/dev/null)" \
  || die "the aweborn-gpu stack does not exist yet (infra/create-gpu.sh)"
[[ "$ID" == i-* ]] || die "could not read the box's instance id from the aweborn-gpu stack"

say "the outer net"
echo "Budget:  \$$USD a month on EC2 spend in account $WANT_ACCOUNT (credits not counted off)"
echo "At 80%:  a mail to $EMAIL"
echo "At 100%: stops $ID and attaches aweborn-gpu-over-budget to aweborn-gpu-keeper (mail to $EMAIL)"
echo "Undo:    aws iam detach-user-policy --user-name aweborn-gpu-keeper --policy-arn arn:aws:iam::$WANT_ACCOUNT:policy/aweborn-gpu-over-budget"
aws cloudformation deploy --stack-name "$STACK" --template-file "$TPL" \
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset \
  --parameter-overrides "InstanceId=$ID" "MonthlyUsd=$USD" "NotifyEmail=$EMAIL"
aws budgets describe-budget-actions-for-budget --account-id "$WANT_ACCOUNT" --budget-name aweborn-gpu-monthly \
  --query 'Actions[].[ActionType,Status]' --output table
