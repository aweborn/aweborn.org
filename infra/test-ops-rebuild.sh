#!/usr/bin/env bash
# Rebuild drill for the operations server, on a THROWAWAY machine. The live
# server is only read from. Like infra/test-dr-restore.sh for the game's VPS.
#
#   AWS_PROFILE=aweborn infra/test-ops-rebuild.sh        (KEEP=1 to keep the test machine)
#
#   1. Creates the stack aweborn-ops-test from the SAME template as the live
#      server: same first boot, same install. Its Tailnet device is ephemeral.
#   2. Waits for the first boot to finish (an empty Paperclip).
#   3. Restores the newest S3 backup onto it as a TEST copy: every agent
#      paused and every routine off, so it cannot act as the company; no Drive
#      mounts; the Drive and calendar sign-ins are checked for but not installed.
#   4. Compares what came back with the live server: agents, tasks, routines,
#      secrets. Checks Paperclip answers and that the secrets key matches.
#   5. Deletes the test stack.
# Needs: AWS sign-in, Tailscale up on this Mac, ~/keys with the two ops keys.
# Cost: one 4 GB instance for about half an hour (cents).
set -euo pipefail
cd "$(dirname "$0")/.."
. infra/ops-common.sh
TEST=aweborn-ops-test
LIVE=aweborn-ops
need_account
[[ -f "$BACKUP_KEY" ]] || die "missing $BACKUP_KEY (run infra/set-ops-backup-key.sh first)"
counts() { tssh "aweborn@$1" "bash $REPO_ON_SERVER/ops/server/db-counts.sh"; }
cleanup() {
  [[ -n "${KEEP:-}" ]] && { echo "KEEP=1: leaving $TEST up. Delete with: aws cloudformation delete-stack --stack-name $TEST"; return; }
  say "cleanup: deleting $TEST"
  tssh "ubuntu@$TEST" 'sudo tailscale logout' >/dev/null 2>&1 || true
  aws cloudformation delete-stack --stack-name "$TEST" && aws cloudformation wait stack-delete-complete --stack-name "$TEST" && echo "deleted"
}

say "1/5 creating the test stack $TEST"
OPS_NAME="$TEST" infra/create-ops.sh --yes
trap cleanup EXIT

say "2/5 waiting for its first boot (about fifteen minutes)"
for i in $(seq 1 90); do
  if tssh "ubuntu@$TEST" 'sudo grep -q "bootstrap complete" /var/log/aweborn-ops-bootstrap.log' 2>/dev/null; then ok=1; break; fi
  sleep 20
done
[[ -n "${ok:-}" ]] || { tssh "ubuntu@$TEST" 'sudo tail -30 /var/log/aweborn-ops-bootstrap.log' || true; die "first boot did not finish in 30 minutes"; }
echo "first boot finished"

say "3/5 restoring the newest backup as a test copy"
infra/restore-ops.sh "$TEST" --test

say "4/5 comparing with the live server"
live="$(counts "$LIVE")"; test="$(counts "$TEST")"
echo "live: $live"
echo "test: $test"
python3 - "$live" "$test" <<'PY'
import json, sys
live, test = (json.loads(a) for a in sys.argv[1:3])
bad = []
for k in ("agents", "routines", "secrets"):
    if live[k] != test[k]: bad.append(f"{k}: live {live[k]}, test {test[k]}")
if test["tasks"] > live["tasks"] or test["tasks"] < live["tasks"] - 25:
    bad.append(f"tasks: live {live['tasks']}, test {test['tasks']}")       # live moves on after the backup
if test["triggers_on"] != 0 or test["agents_paused"] != test["agents"]:
    bad.append("the test copy is NOT quiet")
if bad: sys.exit("MISMATCH: " + "; ".join(bad))
print("counts match (tasks may differ by what happened since the backup); the test copy is quiet")
PY
a="$(tssh "aweborn@$LIVE" 'sha256sum ~/.paperclip/instances/default/secrets/master.key | cut -c1-16')"
b="$(tssh "aweborn@$TEST" 'sha256sum ~/.paperclip/instances/default/secrets/master.key | cut -c1-16')"
[[ "$a" == "$b" ]] && echo "secrets key matches the live server's" || die "secrets key differs from the live server's"

say "5/5 REBUILD DRILL PASSED"
echo "The newest S3 backup restores onto a machine built from the template."
echo "Not covered: starting agents on the copy, and the Drive mounts (the sign-ins are in the archive; they were not installed)."
