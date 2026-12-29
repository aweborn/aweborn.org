#!/usr/bin/env bash
# Moves the GPU box to another availability zone by replacing the machine
# (stack aweborn-gpu). Why: a stopped box can only start in its own zone, and
# us-east-1c had no g6.2xlarge free on 2026-12-28 and again on 2026-12-29.
#
#   AWS_PROFILE=aweborn infra/move-gpu-zone.sh us-east-1b
#
# What changes: the instance id, the Tailnet address, and the disk (empty; the
# weights come back from our own bucket at first boot, a few minutes). The
# month's awake count starts again on the new disk. What does not: the keeper
# user and its key, the worker token, the weights bucket, the schedules.
#
# Before: in the Tailscale admin console, delete the old machine "aweborn-gpu"
# (it is asleep). Otherwise the new one joins as "aweborn-gpu-1".
# After (this script prints the values):
#   1. infra/k3s/genai-service-deployment.yaml: GPU_INSTANCE_ID and GPU_WORKER_URL, then push.
#   2. infra/create-gpu-budget.sh   (points the budget's stop at the new instance)
#
# NOT YET RUN (2026-12-29).
set -euo pipefail
cd "$(dirname "$0")/.."
. infra/ops-common.sh

STACK=aweborn-gpu
TPL=infra/cloudformation-gpu.yml
ZONE="${1:-}"
[[ "$ZONE" =~ ^us-east-1[a-f]$ ]] || die "usage: infra/move-gpu-zone.sh us-east-1b   (a zone of us-east-1)"

need_account
out() { aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
OLD="$(out InstanceId)"
[[ "$OLD" == i-* ]] || die "the $STACK stack has no box"
NOW="$(aws ec2 describe-instances --instance-ids "$OLD" --query 'Reservations[0].Instances[0].Placement.AvailabilityZone' --output text)"
[[ "$NOW" != "$ZONE" ]] || die "the box is already in $ZONE"
TYPE="$(aws ec2 describe-instances --instance-ids "$OLD" --query 'Reservations[0].Instances[0].InstanceType' --output text)"
OFFERED="$(aws ec2 describe-instance-type-offerings --location-type availability-zone \
  --filters "Name=instance-type,Values=$TYPE" "Name=location,Values=$ZONE" --query 'length(InstanceTypeOfferings)' --output text)"
[[ "$OFFERED" == 1 ]] || die "$TYPE is not offered in $ZONE"

say "what this does"
echo "Replaces $OLD ($TYPE in $NOW) with a new machine in $ZONE."
echo "The new one installs itself and fetches the weights from our bucket (allow 15 minutes), makes two test pictures, then sleeps."
echo "If $ZONE has no machine free either, the update fails and rolls back; the old box is untouched."
if [[ "${2:-}" != --yes ]]; then
  read -r -p 'Type "move" to go ahead: ' ok
  [[ "$ok" == move ]] || { echo "Not moved."; exit 0; }
fi

# CloudFormation makes the new machine first and deletes the old one afterwards;
# the old one refuses deletion until this is off.
aws ec2 modify-instance-attribute --instance-id "$OLD" --no-disable-api-termination
# Parameters not named here keep their values (the Tailscale secret and the worker token among them).
aws cloudformation deploy --stack-name "$STACK" --template-file "$TPL" \
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset \
  --parameter-overrides "AvailabilityZone=$ZONE"
NEW="$(out InstanceId)"
say "moved"
echo "New instance: $NEW in $ZONE (was $OLD)"
echo "Watch the first boot:  ssh ubuntu@aweborn-gpu 'sudo tail -f /var/log/aweborn-gpu-setup.log'"
echo "Its Tailnet address:   tailscale status | grep aweborn-gpu"
echo "Then: GPU_INSTANCE_ID=$NEW and GPU_WORKER_URL=http://<that address>:8190 in infra/k3s/genai-service-deployment.yaml, push,"
echo "      and AWS_PROFILE=aweborn infra/create-gpu-budget.sh"
