#!/usr/bin/env bash
# Rebuild drill for the operations server, on a THROWAWAY machine. The live
# server is only read from. Like infra/test-dr-restore.sh for the game's VPS.
#
#   AWS_PROFILE=aweborn infra/test-ops-rebuild.sh
#   KEEP=fail ...   keep the test machine if the drill does not pass, to look at it
#   KEEP=1 ...      keep it whatever happens
#   ... --fresh     first delete a test machine that an earlier drill kept, then run
#   ... --delete    only delete a kept test machine
#
#   1. Creates the stack aweborn-ops-test from the SAME template as the live
#      server: same first boot, same install. Its Tailnet device is ephemeral.
#   2. Waits for the first boot to finish (an empty Paperclip), and prints what
#      it said about the agents' own Linux users.
#   3. Restores the newest S3 backup onto it as a TEST copy: every agent
#      paused and every routine off, so it cannot act as the company; no Drive
#      mounts; the Drive and calendar sign-ins are checked for but not installed.
#   4. Compares what came back with the live server: agents, tasks, routines,
#      secrets. Checks Paperclip answers and that the secrets key matches.
#   5. Runs the agents' self-test for every role on the rebuilt machine
#      (ops/server/agent-user/selftest.sh): each agent's Linux user reaches what
#      it should and nothing else, and stopping a run stops its processes.
#   6. Deletes the test stack.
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
  local why=""
  if [[ "${KEEP:-}" == fail ]]; then
    [[ -n "${passed:-}" ]] || why="KEEP=fail and the drill did not pass"
  elif [[ -n "${KEEP:-}" ]]; then
    why="KEEP=$KEEP"
  fi
  if [[ -n "$why" ]]; then
    echo
    echo "$why: leaving $TEST up. After a restore it holds a copy of the company's secrets, so delete it when done:"
    echo "  AWS_PROFILE=aweborn infra/test-ops-rebuild.sh --delete        (or --fresh, to delete it and run the drill again)"
    return
  fi
  delete_test
}
# Takes the machine off the Tailnet first, so its name is free for the next one,
# then deletes the stack and waits until it is gone.
delete_test() {
  say "deleting $TEST"
  tssh "ubuntu@$TEST" 'sudo tailscale logout' < /dev/null >/dev/null 2>&1 || true
  aws cloudformation delete-stack --stack-name "$TEST"
  aws cloudformation wait stack-delete-complete --stack-name "$TEST"
  echo "deleted"
}
test_exists() { aws cloudformation describe-stacks --stack-name "$TEST" >/dev/null 2>&1; }
case "${1:-}" in
  "") ;;
  --delete)
    if test_exists; then delete_test; else echo "There is no $TEST to delete."; fi
    exit 0 ;;
  --fresh)
    if test_exists; then echo "A test machine from an earlier drill is still up. Removing it first."; delete_test; fi ;;
  *) die "usage: infra/test-ops-rebuild.sh [--fresh | --delete]" ;;
esac

say "1/6 creating the test stack $TEST"
OPS_NAME="$TEST" infra/create-ops.sh --yes
trap cleanup EXIT

say "2/6 waiting for its first boot (about fifteen minutes)"
for i in $(seq 1 90); do
  if tssh "ubuntu@$TEST" 'sudo grep -q "bootstrap complete" /var/log/aweborn-ops-bootstrap.log' 2>/dev/null; then ok=1; break; fi
  sleep 20
done
[[ -n "${ok:-}" ]] || { tssh "ubuntu@$TEST" 'sudo tail -30 /var/log/aweborn-ops-bootstrap.log' || true; die "first boot did not finish in 30 minutes"; }
echo "first boot finished. What it said about the agents' own users:"
tssh "ubuntu@$TEST" 'sudo grep -E "switch at|fence:|restarted Paperclip|NEW USERS|selftest|SELFTEST|browser:" /var/log/aweborn-ops-bootstrap.log' < /dev/null \
  || echo "  (nothing: step 7 of the setup did not report)"

say "3/6 restoring the newest backup as a test copy"
infra/restore-ops.sh "$TEST" --test

say "4/6 comparing with the live server"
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

say "5/6 the agents' own Linux users on the rebuilt machine"
roles="$(tssh "ubuntu@$TEST" 'sudo ls /srv/aweborn/agents' < /dev/null)" || die "could not list /srv/aweborn/agents on $TEST"
[[ -n "$roles" ]] || die "the rebuilt machine has no agent users (/srv/aweborn/agents is empty)"
failed=""
for r in $roles; do
  tssh "ubuntu@$TEST" "sudo aweborn-selftest $r" < /dev/null || failed+=" $r"       # from root's own copy of the repository
done
[[ -z "$failed" ]] || die "the agents' own users do not hold on the rebuilt machine for:$failed"
echo "every agent's own user holds on the rebuilt machine"

passed=1
say "6/6 REBUILD DRILL PASSED"
echo "The newest S3 backup restores onto a machine built from the template, and each agent's own Linux user holds there."
echo "Not covered: starting agents on the copy, and the Drive mounts (the sign-ins are in the archive; they were not installed)."
