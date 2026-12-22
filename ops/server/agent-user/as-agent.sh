#!/bin/bash
# Runs as an agent's Linux user, started by the switch (claude-switch.sh). Posts
# the watcher that cleans up after this run (watch.sh), then becomes the program
# it was given.
umask 007
if [[ -n "${AWEBORN_SWITCH_PID:-}" && -n "${AWEBORN_SWITCH_RUN:-}" ]]; then
  /usr/bin/setsid /usr/local/lib/aweborn-agents/watch.sh "$AWEBORN_SWITCH_PID" "$AWEBORN_SWITCH_RUN" < /dev/null > /dev/null 2>&1 &
fi
exec "$@"
