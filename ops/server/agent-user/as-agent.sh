#!/bin/bash
# Runs as an agent's Linux user, started by the switch (claude-switch.sh). Starts
# the program it is given, after posting a watcher: when the switch is gone the
# watcher stops every process of this run, wherever it has wandered. A run's
# processes are known by the life line's name in their environment.
umask 007
life="${AWEBORN_SWITCH_LIFE:-}"
if [[ -p "$life" ]]; then
  (
    exec 0<&- >/dev/null 2>&1                        # hold none of the run's pipes open
    read -r _ < "$life"                              # returns when the switch has ended
    stop() {
      local e p
      for e in /proc/[0-9]*/environ; do
        p="${e#/proc/}"; p="${p%/environ}"
        [[ "$p" == "$BASHPID" ]] && continue
        /usr/bin/grep -qzxF "AWEBORN_SWITCH_LIFE=$life" "$e" 2>/dev/null && kill "-$1" "$p" 2>/dev/null
      done
    }
    stop TERM; /bin/sleep 8; stop KILL
  ) &
fi
exec "$@"
