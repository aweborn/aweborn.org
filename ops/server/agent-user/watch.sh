#!/bin/bash
# Runs as an agent's Linux user beside one run, in a session of its own (Paperclip
# takes a run to be over when the process group it started is empty, and this
# watcher outlives the run by a moment). It waits for the switch to end, however
# it ends, then stops every process of that run, wherever it has wandered. A run's
# processes are known by AWEBORN_SWITCH_RUN in their environment.
#   watch.sh <the switch's process id> <the run's folder>
pid="$1"; run="$2"
birth() { /usr/bin/sed 's/.*) //' "/proc/$pid/stat" 2>/dev/null | /usr/bin/cut -d' ' -f20; }   # start time: tells a reused id apart
born="$(birth)"; [[ -n "$born" ]] || born=gone
while [[ "$(birth)" == "$born" ]]; do /bin/sleep 1; done
left() {   # left <signal>: signals what is left of the run; fails when nothing was
  local f p any=1
  for f in $(/usr/bin/grep -lzxF "AWEBORN_SWITCH_RUN=$run" /proc/[0-9]*/environ 2>/dev/null); do
    p="${f#/proc/}"; p="${p%/environ}"
    [[ "$p" == "$$" ]] && continue
    kill "-$1" "$p" 2>/dev/null && any=0
  done
  return $any
}
left TERM || exit 0
for _ in 1 2 3 4 5 6 7 8; do /bin/sleep 1; left 0 || exit 0; done
left KILL
exit 0
