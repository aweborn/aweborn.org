#!/bin/bash
# Runs as an agent's Linux user, started by the switch (claude-switch.sh). Posts
# the watcher that cleans up after this run (watch.sh), asks root for a GitHub
# token if this role has one, then becomes the program it was given.
umask 007
if [[ -n "${AWEBORN_SWITCH_PID:-}" && -n "${AWEBORN_SWITCH_RUN:-}" ]]; then
  /usr/bin/setsid /usr/local/lib/aweborn-agents/watch.sh "$AWEBORN_SWITCH_PID" "$AWEBORN_SWITCH_RUN" < /dev/null > /dev/null 2>&1 &
fi
# A GitHub token for this run, when this role has an App: root trades the App's
# key for it (github-token.sh, the one thing sudo lets an agent's user run). No
# App, or GitHub not answering: the run starts anyway and the agent cannot push.
# The self-test asks for itself.
if [[ -z "${AWEBORN_SWITCH_CHECK:-}" ]]; then
  tok="$(/usr/bin/sudo -n /usr/local/lib/aweborn-agents/github-token.sh 2>/dev/null || true)"
  [[ -z "$tok" ]] || export GH_TOKEN="$tok"
  unset tok
fi
exec "$@"
