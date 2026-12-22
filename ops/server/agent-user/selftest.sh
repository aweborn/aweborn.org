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
# Paperclip's address, as a run is given it: this machine's own Tailnet name.
# (A copy of the server built for a rebuild drill must test itself, not the live one.)
api="${PAPERCLIP_API_URL:-}"
if [[ -z "$api" ]]; then
  self="$(tailscale status --json 2>/dev/null | jq -r '.Self.DNSName // empty' 2>/dev/null | sed 's/\.$//')"
  api="http://${self:-aweborn-ops}:3100"
fi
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
sudo -u aweborn ROLE="$role" API="$api" bash -c "$fixture"'
  AWEBORN_SWITCH_CHECK=1 claude "$@" < /dev/null; rc=$?; cleanup; exit $rc'
rc1=$?
sleep 3     # the watcher notices the end of the run within a second
if pgrep -u "$user" -f /usr/local/lib/aweborn-agents/watch.sh >/dev/null; then
  echo "  note  a watcher of $user is still running: a real run in progress, or this test's did not end"
else
  echo "  ok    nothing of the test is left running after a normal end"
fi

# Everything above starts from a fresh login of aweborn. Paperclip does not: it
# runs under aweborn's service manager, which keeps the groups it was started
# with. Started before this agent's user existed, it cannot hand a run's scratch
# folder to the agent, and real runs fail although the checks above pass.
rc3=0
mgr="$(systemctl show -p MainPID --value "user@$(id -u aweborn).service" 2>/dev/null)"
gid="$(getent group "$user" | cut -d: -f3)"
if [[ "$mgr" =~ ^[1-9][0-9]*$ && -r "/proc/$mgr/status" && -n "$gid" ]]; then
  if awk '/^Groups:/ { for (i = 2; i <= NF; i++) print $i }' "/proc/$mgr/status" | grep -qx "$gid"; then
    echo "  ok    Paperclip's service manager is in the group of $user"
  else
    echo "  WRONG Paperclip's service manager was started before $user existed. When no agent is running: sudo systemctl restart user@$(id -u aweborn).service"
    rc3=1
  fi
else
  echo "  note  could not find the service manager of aweborn (is Paperclip running?); its groups were not checked"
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
why=""; [[ $rc3 -eq 0 ]] || why=" (Paperclip's service manager is not in its group: restart it)"
if [[ $rc1 -eq 0 && $rc2 -eq 0 && $rc3 -eq 0 ]]; then echo "selftest passed for $user${quick:+ (reach only)}"; else echo "SELFTEST FAILED for $user$why"; exit 1; fi
