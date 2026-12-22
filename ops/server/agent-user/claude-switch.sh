#!/bin/bash
# aweborn-agents switch. ops/server/setup-lightsail.sh installs this file as the
# machine's "claude" command. Edit it here, in the repository, never on the server.
#
# With nothing special in the environment it starts Claude Code exactly as before.
# When Paperclip (Linux user aweborn) starts it with
#   CLAUDE_CONFIG_DIR=/srv/aweborn/agents/<role>/claude
# Claude Code runs as the Linux user agent-<role> instead. Paperclip assumes an
# agent is the same user as itself, so everything it hands the run that lives in
# its own home is first copied, shared or pointed somewhere the agent can reach:
#   1. three paths on the command line (instructions, tool settings, skills): copied
#   2. the run's scratch folder in /tmp: shared with the agent's group
#   3. the working directory, a private folder per task: one in the agent's home instead
#   4. AGENT_HOME, the agent's own files for this run: copied; changes are NOT sent back
#   5. GH_CONFIG_DIR and the login-session variables of Paperclip's user: pointed away;
#      AWEBORN_REPO names the agent's own copy of the repository
# The agent's user can never enter /home/aweborn. This file is root-owned because
# it runs as aweborn before the change of user: an agent able to edit it could run
# programs as Paperclip. Why each step exists: ops/server/README.md, "Separate users".
real=/usr/local/lib/aweborn-agents/real/claude
lib=/usr/local/lib/aweborn-agents
agents=/srv/aweborn/agents
ops_home=/home/aweborn

case "${CLAUDE_CONFIG_DIR:-}" in "$agents"/*/claude) ;; *) exec "$real" "$@" ;; esac
[[ "$(/usr/bin/id -un)" == aweborn ]] || exec "$real" "$@"     # already the agent (a nested claude), or a person

fail() { echo "claude switch: $*" >&2; exit 78; }
role="${CLAUDE_CONFIG_DIR#"$agents"/}"; role="${role%/claude}"; user="agent-$role"; home="$agents/$role"
[[ "$role" =~ ^[a-z0-9-]+$ ]] && /usr/bin/id "$user" >/dev/null 2>&1 \
  || fail "no Linux user for CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR; not starting as aweborn instead"

umask 027
stage="$home/run/$$"                                 # this run's copies; the agent may read, not change
/usr/bin/find "$home/run" -mindepth 1 -maxdepth 1 -mmin +1440 -exec /bin/rm -rf {} + 2>/dev/null
/bin/rm -rf "$stage"; /bin/mkdir "$stage" || fail "cannot write $home/run (after a new agent user is made, Paperclip must be restarted once to join its group)"
keep=()                                              # NAME=value handed to the agent's process by name

copy_in() {   # copy_in <path in Paperclip's home> <name> [w]: copies it, prints where
  local dst; dst="$stage/$2/$(/usr/bin/basename "$1")"
  /bin/mkdir -p "$stage/$2" && /bin/cp -rL "$1" "$dst" || return 1
  if [[ "${3:-}" == w ]]; then
    /bin/chmod -R g+rwX "$stage/$2" && /usr/bin/find "$stage/$2" -type d -exec /bin/chmod g+s {} + || return 1
  else
    /bin/chmod -R g+rX "$stage/$2" || return 1
  fi
  printf '%s' "$dst"
}

# 1. Paths on the command line.
args=()
while (($#)); do
  case "$1" in
    --append-system-prompt-file|--mcp-config|--add-dir)
      if (($# >= 2)) && [[ "$2" == "$ops_home"/* && -e "$2" ]]; then
        dst="$(copy_in "$2" "${1#--}")" || fail "could not copy $2 for $user"
        args+=("$1" "$dst"); shift 2; continue
      fi ;;
  esac
  args+=("$1"); shift
done

# 2. The run's scratch folder. Shared once, while only Paperclip has written to it:
# a recursive change of group on a folder the agent can already write to could be
# steered, by a link swapped in at the right moment, onto one of Paperclip's own files.
for v in TMPDIR TMP TEMP PAPERCLIP_TMPDIR PAPERCLIP_SCRATCH_DIR PAPERCLIP_RUN_SCRATCH_DIR PAPERCLIP_TASK_SCRATCH_DIR; do
  d="${!v:-}"; [[ -n "$d" ]] || continue
  keep+=("$v=$d")                                    # sudo may drop these
  for t in "${d%/*}" "$d"; do                        # the folder Paperclip made, then the one named
    if [[ "$t" == /tmp/pc-* && -d "$t" && ! -L "$t" && -O "$t" && "$(/usr/bin/stat -c %G "$t")" != "$user" ]]; then
      /bin/chgrp -R "$user" "$t" && /bin/chmod -R g+rwX "$t" && /usr/bin/find "$t" -type d -exec /bin/chmod g+s {} + \
        || fail "could not share $t with $user"
    fi
  done
done

# 3. The working directory. Paperclip starts a task without a repository in
# ~/.paperclip/.../isolated-workspace-attempts/<company>/<task>/<attempt>, which the
# agent cannot enter; inside one, Claude Code cannot start a single command.
here="$(pwd -P)"
if [[ "$here" == "$ops_home" || "$here" == "$ops_home"/* ]]; then
  IFS=/ read -r -a seg <<< "$here"; n=${#seg[@]}
  case "$here" in
    */isolated-workspace-attempts/*/*/*) rel="${seg[n-2]}/${seg[n-1]}" ;;   # task/attempt
    */isolated-workspaces/*/*)           rel="${seg[n-1]}" ;;               # task
    *)                                   rel="other/${seg[n-1]}" ;;
  esac
  [[ "$rel" =~ ^[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)?$ ]] || fail "unexpected working directory $here"
  work="$home/tasks/$rel"; top="$home/tasks/${rel%%/*}"   # only this process can add or rename folders under tasks/
  /bin/mkdir -p "$work" && /bin/chmod 2750 "$top" && /bin/chmod 2770 "$work" || fail "cannot make $work"
  cd "$work" 2>/dev/null && [[ "$(pwd -P)" == "$work" ]] || fail "$work is not a plain folder"
  [[ "${PAPERCLIP_WORKSPACE_CWD:-}" == "$here" ]] && keep+=("PAPERCLIP_WORKSPACE_CWD=$work")
fi

# 4. The agent's own files for this run (its instructions and notes).
if [[ "${AGENT_HOME:-}" == "$ops_home"/* && -d "$AGENT_HOME" ]]; then
  d="$(copy_in "$AGENT_HOME" agent-home w)" || fail "could not copy AGENT_HOME for $user"
  keep+=("AGENT_HOME=$d")
fi

# 5. Paperclip's own GitHub settings are not the agent's. And the agent's copy of
# the repository is its own (the rules every agent reads say: pull in $AWEBORN_REPO).
[[ "${GH_CONFIG_DIR:-}" == "$ops_home"/* ]] && keep+=("GH_CONFIG_DIR=$home/.config/gh")
keep+=("AWEBORN_REPO=$home/aweborn.org")

# Stopping. Paperclip stops a run by signalling the process it started, which is
# this one; it is not allowed to signal another user's processes. So this process
# stays as the parent, and the agent's side watches for its end (watch.sh) and then
# stops everything of this run, known by AWEBORN_SWITCH_RUN in its environment.
keep+=("AWEBORN_SWITCH_PID=$$" "AWEBORN_SWITCH_RUN=$stage")

target=("$real" "${args[@]}")
[[ -n "${AWEBORN_SWITCH_CHECK:-}" ]] && target=("$lib/check.sh" "${args[@]}")    # ops/server/agent-user/selftest.sh

/usr/bin/sudo -n --preserve-env -u "$user" -- /usr/bin/env --default-signal=INT --default-signal=QUIT \
  -u XDG_RUNTIME_DIR -u DBUS_SESSION_BUS_ADDRESS -u NOTIFY_SOCKET \
  HOME="$home" USER="$user" LOGNAME="$user" "${keep[@]}" "$lib/as-agent.sh" "${target[@]}" <&0 &
child=$!
trap 'exit 143' TERM INT HUP QUIT
wait "$child"
exit $?
