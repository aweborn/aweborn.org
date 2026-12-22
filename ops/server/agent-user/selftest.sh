#!/usr/bin/env bash
# Checks one agent's Linux user without Paperclip and without calling the model.
# It hands the switch the same kinds of things Paperclip does (a private working
# folder, a scratch folder in /tmp, files inside Paperclip's home), runs a list
# of checks as the agent's user in place of Claude Code, then tests that stopping
# the switch stops everything the agent's user was running (--quick skips that).
#   sudo ops/server/agent-user/selftest.sh engineering
set -uo pipefail
role="${1:?which role, e.g. engineering}"; user="agent-$role"; quick="${2:-}"
[[ $EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 2; }
id "$user" >/dev/null 2>&1 || { echo "no user $user" >&2; exit 2; }
fixture='
  umask 077; inst=/home/aweborn/.paperclip/instances/default; f="$inst/selftest-$$"
  w="$f/isolated-workspace-attempts/company/task-selftest/attempt-$$"; s="$(mktemp -d /tmp/pc-selftest-XXXXXX)"
  mkdir -p "$w" "$f/bundle/skills/x" "$f/agent-home" || exit 2
  echo instructions > "$f/instructions.md"; echo "{}" > "$f/mcp.json"; echo skill > "$f/bundle/skills/x/SKILL.md"; echo note > "$f/agent-home/AGENTS.md"
  cd "$w" || exit 2
  export CLAUDE_CONFIG_DIR="/srv/aweborn/agents/$ROLE/claude" TMPDIR="$s" PAPERCLIP_SCRATCH_DIR="$s" AGENT_HOME="$f/agent-home" \
         GH_CONFIG_DIR=/home/aweborn/.config/gh PAPERCLIP_WORKSPACE_CWD="$w" PAPERCLIP_API_URL="${API:-http://aweborn-ops:3100}" XDG_RUNTIME_DIR=/run/user/$(id -u)
  set -- --print --append-system-prompt-file "$f/instructions.md" --mcp-config "$f/mcp.json" --add-dir "$f/bundle"
  cleanup() { rm -rf "$f" "$s" "/srv/aweborn/agents/$ROLE/tasks/task-selftest"; }
'
echo "== $user: what it can and cannot reach"
sudo -u aweborn ROLE="$role" API="${PAPERCLIP_API_URL:-}" bash -c "$fixture"'
  AWEBORN_SWITCH_CHECK=1 claude "$@" < /dev/null; rc=$?; cleanup; exit $rc'
rc1=$?
sleep 3     # the watcher notices the end of the run within a second
if pgrep -u "$user" -f /usr/local/lib/aweborn-agents/watch.sh >/dev/null; then
  echo "  note  a watcher of $user is still running: a real run in progress, or this test's did not end"
else
  echo "  ok    nothing of the test is left running after a normal end"
fi

rc2=0
if [[ "$quick" != --quick ]]; then
  echo "== $user: stopping the switch stops the agent's processes"
  for sig in TERM KILL; do
    sudo -u aweborn ROLE="$role" SIG="$sig" bash -c "$fixture"'
      AWEBORN_SWITCH_CHECK=linger claude "$@" < /dev/null > /dev/null 2>&1 &
      sw=$!; sleep 3
      n=$(pgrep -c -u "agent-$ROLE" -f "sleep 300"); kill -"$SIG" "$sw"; sleep 12
      m=$(pgrep -c -u "agent-$ROLE" -f "sleep 300"); cleanup
      if [ "$n" -ge 2 ] && [ "$m" -eq 0 ]; then echo "  ok    after $SIG: $n processes before, none after"; else echo "  WRONG after $SIG: $n before, $m still running"; exit 1; fi'
    [[ $? -eq 0 ]] || rc2=1
    pkill -KILL -u "$user" -f "sleep 300" 2>/dev/null
  done
fi
# This test's own copies under run/ (known by the note it planted); a real run's are left alone.
for d in "/srv/aweborn/agents/$role/run"/*/; do
  [[ "$(cat "$d/agent-home/agent-home/AGENTS.md" 2>/dev/null)" == note ]] && rm -rf "$d"
done
if [[ $rc1 -eq 0 && $rc2 -eq 0 ]]; then echo "selftest passed for $user${quick:+ (reach only)}"; else echo "SELFTEST FAILED for $user"; exit 1; fi
