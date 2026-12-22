#!/usr/bin/env bash
# Creates the aweborn-ops stack (the operations server) the first time.
#
#   infra/create-ops.sh          # shows what it will create, asks for "create"
#   infra/create-ops.sh --yes    # no prompt (for a session Alex has told to go ahead)
#
# The Tailscale OAuth secret (scope auth_keys, tag tag:ops) is read from
# ~/keys/AWEBORN_TAILSCALE_OPS_OAUTH_SECRET.txt and handed to AWS in a 0600
# temp file, never on a command line and never printed. After creation it turns
# on termination protection and sets the stack policy, which the infra check
# expects. Later template changes: infra/cfn-preview.sh aweborn-ops, then
# aws cloudformation deploy with no parameter overrides (HANDOFF -> Infrastructure stacks).
set -euo pipefail
cd "$(dirname "$0")/.."
# A test copy (infra/test-ops-rebuild.sh) sets OPS_NAME to something else: the
# stack, the instance and the Tailnet device all take that name, the device is
# ephemeral, and the stack gets no termination protection or stack policy.
STACK="${OPS_NAME:-aweborn-ops}"
TPL=infra/cloudformation-ops.yml
POLICY=infra/cloudformation-ops.stack-policy.json
KEY_FILE="${AWEBORN_KEYS_DIR:-$HOME/keys}/AWEBORN_TAILSCALE_OPS_OAUTH_SECRET.txt"

if aws cloudformation describe-stacks --stack-name "$STACK" >/dev/null 2>&1; then
  echo "$STACK already exists. Use infra/cfn-preview.sh $STACK and aws cloudformation deploy." >&2; exit 1
fi
[[ -f "$KEY_FILE" ]] || { echo "Missing $KEY_FILE (Tailscale admin -> OAuth clients: scope auth_keys, tag tag:ops)." >&2; exit 1; }
SECRET="$(tr -d '[:space:]' < "$KEY_FILE")"
case "$SECRET" in tskey-client-*) ;; *) echo "$KEY_FILE does not hold a tskey-client-... secret." >&2; exit 1 ;; esac

aws cloudformation validate-template --template-body "file://$TPL" >/dev/null
echo "Account: $(aws sts get-caller-identity --query Account --output text)"
echo "Creates stack $STACK from $TPL: one Lightsail instance (4 GB, a new monthly charge),"
echo "an IMDS-hardening Lambda and its role. No public ports except the Lightsail console's SSH."
if [[ "${1:-}" != --yes ]]; then
  read -r -p 'Type "create" to go ahead: ' ok
  [[ "$ok" == create ]] || { echo "Not created."; exit 0; }
fi

WORK="$(mktemp -d)"; chmod 700 "$WORK"; trap 'rm -rf "$WORK"' EXIT
SECRET="$SECRET" OPS_NAME="$STACK" python3 - > "$WORK/params.json" <<'PY'
import json, os
p = [{"ParameterKey": "TailscaleOAuthSecret", "ParameterValue": os.environ["SECRET"]}]
name = os.environ.get("OPS_NAME", "aweborn-ops")
if name != "aweborn-ops":
    p += [{"ParameterKey": "InstanceName", "ParameterValue": name},
          {"ParameterKey": "TailnetHostname", "ParameterValue": name},
          {"ParameterKey": "TailnetEphemeral", "ParameterValue": "true"}]
print(json.dumps(p))
PY
unset SECRET
if [[ "$STACK" == aweborn-ops ]]; then
  aws cloudformation create-stack --stack-name "$STACK" --template-body "file://$TPL" \
    --capabilities CAPABILITY_NAMED_IAM --enable-termination-protection \
    --stack-policy-body "file://$POLICY" --parameters "file://$WORK/params.json" >/dev/null
else
  aws cloudformation create-stack --stack-name "$STACK" --template-body "file://$TPL" \
    --capabilities CAPABILITY_NAMED_IAM --parameters "file://$WORK/params.json" >/dev/null
fi
rm -f "$WORK/params.json"
echo "Creating... (about three minutes; the instance then spends ten more installing itself)"
aws cloudformation wait stack-create-complete --stack-name "$STACK"
aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[0].Outputs' --output table
echo "Watch the first boot:  ssh ubuntu@$STACK 'sudo tail -f /var/log/aweborn-ops-bootstrap.log'"
