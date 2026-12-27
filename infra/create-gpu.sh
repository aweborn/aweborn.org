#!/usr/bin/env bash
# Creates the GPU box (stack aweborn-gpu, infra/cloudformation-gpu.yml): one EC2
# machine with a graphics card for Aweborn's own models. Run once, signed in to
# Aweborn's AWS account. It refuses to start if the account's GPU limit is too
# low, resolves the machine image once, shows what it will create and what that
# costs, and asks before creating anything.
#
#   AWS_PROFILE=aweborn infra/create-gpu.sh            # asks "create"
#   INSTANCE_TYPE=g6e.xlarge infra/create-gpu.sh       # another card
#   AMI_ID=ami-... infra/create-gpu.sh                 # a machine image you chose
#
# Needs in ~/keys (never in this repository):
#   AWEBORN_TAILSCALE_GPU_OAUTH_SECRET.txt   Tailscale admin -> OAuth clients: scope auth_keys, tag tag:gpu
# Makes, if missing:
#   AWEBORN_GPU_WORKER_TOKEN.txt             the secret shared by the box and the genai service
#
# NOT YET RUN (2026-12-27). The limit was 0 when this was written (2026-12-23);
# AWS granted 8 vCPUs on 2026-12-24 (case 179807678500807). Running it is Alex's choice.
# Afterwards: server/gpu-worker/README.md -> "After the box exists".
set -euo pipefail
cd "$(dirname "$0")/.."
. infra/ops-common.sh

STACK=aweborn-gpu
TPL=infra/cloudformation-gpu.yml
TYPE="${INSTANCE_TYPE:-g6.2xlarge}"
KEYS="${AWEBORN_KEYS_DIR:-$HOME/keys}"
TS_FILE="$KEYS/AWEBORN_TAILSCALE_GPU_OAUTH_SECRET.txt"
TOKEN_FILE="$KEYS/AWEBORN_GPU_WORKER_TOKEN.txt"
AMI_PARAM="${GPU_AMI_PARAM:-/aws/service/deeplearning/ami/x86_64/base-oss-nvidia-driver-gpu-ubuntu-24.04/latest/ami-id}"

case "$TYPE" in
  g6.xlarge|g6e.xlarge) VCPUS=4 ;;
  g6.2xlarge|g5.2xlarge|g6e.2xlarge) VCPUS=8 ;;
  *) die "unknown INSTANCE_TYPE $TYPE (the template allows g6.xlarge, g6.2xlarge, g5.2xlarge, g6e.xlarge, g6e.2xlarge)" ;;
esac

need_account
if aws cloudformation describe-stacks --stack-name "$STACK" >/dev/null 2>&1; then
  die "$STACK already exists. Use infra/cfn-preview.sh $STACK and aws cloudformation deploy."
fi

# The limit counts vCPUs across every G and VT instance that is running.
LIMIT="$(aws service-quotas get-service-quota --service-code ec2 --quota-code L-DB2E81BA --query 'Quota.Value' --output text)"
LIMIT="${LIMIT%.*}"
(( LIMIT >= VCPUS )) || die "the account may run $LIMIT vCPUs of GPU instances and $TYPE needs $VCPUS. AWS granted 8 on 2026-12-24 (case 179807678500807); a bigger machine needs a new request: Service Quotas -> EC2 -> Running On-Demand G and VT instances."

[[ -f "$TS_FILE" ]] || die "missing $TS_FILE (Tailscale admin -> OAuth clients: scope auth_keys, tag tag:gpu; the tag must exist in the Tailnet policy first)"
TS_SECRET="$(tr -d '[:space:]' < "$TS_FILE")"
case "$TS_SECRET" in tskey-client-*) ;; *) die "$TS_FILE does not hold a tskey-client-... secret" ;; esac

if [[ ! -f "$TOKEN_FILE" ]]; then
  ( umask 077; openssl rand -hex 24 > "$TOKEN_FILE" )
  echo "Made $TOKEN_FILE (the box and the genai service share it; it is not shown)."
fi
TOKEN="$(tr -d '[:space:]' < "$TOKEN_FILE")"
[[ "$TOKEN" =~ ^[A-Za-z0-9_-]{24,128}$ ]] || die "$TOKEN_FILE must hold 24 to 128 letters, digits, _ or -"

AMI="${AMI_ID:-}"
if [[ -z "$AMI" ]]; then
  AMI="$(aws ssm get-parameter --name "$AMI_PARAM" --query 'Parameter.Value' --output text 2>/dev/null)" \
    || die "could not read the machine image from $AMI_PARAM. Pass AMI_ID=ami-... (AWS Deep Learning Base OSS Nvidia Driver GPU AMI, Ubuntu 24.04)."
fi
[[ "$AMI" == ami-* ]] || die "not a machine image id: $AMI"

aws cloudformation validate-template --template-body "file://$TPL" >/dev/null
say "what this creates"
echo "Account:  $WANT_ACCOUNT"
echo "Stack:    $STACK from $TPL"
echo "Machine:  one $TYPE ($VCPUS vCPUs of the $LIMIT allowed), image $AMI, 200 GB disk"
echo "Also:     a private bucket for the weights, the box's role, a user that may start the box, a daily stop"
echo "Cost:     the disk is billed always (about \$21 a month). The machine is billed by the second"
echo "          while it is awake (g6.2xlarge: about \$0.98 an hour) and puts itself to sleep after 15 quiet minutes."
echo "First boot: it stays awake while it installs itself and fetches about 20 GB of weights (allow 30 minutes),"
echo "          makes two test pictures, then sleeps."
if [[ "${1:-}" != --yes ]]; then
  read -r -p 'Type "create" to go ahead: ' ok
  [[ "$ok" == create ]] || { echo "Not created."; exit 0; }
fi

WORK="$(mktemp -d)"; chmod 700 "$WORK"; trap 'rm -rf "$WORK"' EXIT
TS_SECRET="$TS_SECRET" TOKEN="$TOKEN" AMI="$AMI" TYPE="$TYPE" python3 - > "$WORK/params.json" <<'PY'
import json, os
print(json.dumps([
    {"ParameterKey": "TailscaleOAuthSecret", "ParameterValue": os.environ["TS_SECRET"]},
    {"ParameterKey": "WorkerToken", "ParameterValue": os.environ["TOKEN"]},
    {"ParameterKey": "ImageId", "ParameterValue": os.environ["AMI"]},
    {"ParameterKey": "InstanceType", "ParameterValue": os.environ["TYPE"]},
]))
PY
unset TS_SECRET TOKEN
aws cloudformation create-stack --stack-name "$STACK" --template-body "file://$TPL" \
  --capabilities CAPABILITY_NAMED_IAM --enable-termination-protection \
  --parameters "file://$WORK/params.json" >/dev/null
rm -f "$WORK/params.json"
echo "Creating... (a few minutes; the box then spends about half an hour installing itself)"
aws cloudformation wait stack-create-complete --stack-name "$STACK"
aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[0].Outputs' --output table
echo "Watch the first boot:  ssh ubuntu@aweborn-gpu 'sudo tail -f /var/log/aweborn-gpu-setup.log'"
echo "Then:                  server/gpu-worker/README.md -> After the box exists"
