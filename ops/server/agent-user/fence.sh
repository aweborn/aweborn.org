#!/bin/bash
# Keeps the agents' Linux users away from Paperclip's database, which listens on
# this machine with a well-known password. Run as root at boot by
# aweborn-agent-fence.service and by ops/server/setup-lightsail.sh. Safe to run again.
set -euo pipefail
PORT=54329
for ipt in iptables ip6tables; do
  command -v "$ipt" >/dev/null || continue
  "$ipt" -N AWEBORN-AGENTS 2>/dev/null || "$ipt" -F AWEBORN-AGENTS
  "$ipt" -C OUTPUT -j AWEBORN-AGENTS 2>/dev/null || "$ipt" -I OUTPUT 1 -j AWEBORN-AGENTS
  for u in $(getent group aweborn-agents | cut -d: -f4 | tr ',' ' '); do
    "$ipt" -A AWEBORN-AGENTS -o lo -p tcp --dport "$PORT" -m owner --uid-owner "$u" -j REJECT --reject-with tcp-reset
  done
done
# The same database also answers on a socket in /tmp that anyone may open. The
# setting in postgresql.conf closes it at the next start; this closes it now.
[[ -S /tmp/.s.PGSQL.$PORT ]] && chmod 700 "/tmp/.s.PGSQL.$PORT"
exit 0
