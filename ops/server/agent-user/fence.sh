#!/bin/bash
# Keeps the agents' Linux users away from Paperclip's database, which listens on
# this machine with a well-known password. Run as root at boot by
# aweborn-agent-fence.service and by ops/server/setup-lightsail.sh. Safe to run again.
# A table of its own in nftables: it does not touch the rules Tailscale keeps.
set -euo pipefail
PORT=54329
uids=""
for u in $(getent group aweborn-agents | cut -d: -f4 | tr ',' ' '); do uids+="${uids:+, }$(id -u "$u")"; done
nft list table inet aweborn_agents >/dev/null 2>&1 && nft delete table inet aweborn_agents
if [[ -n "$uids" ]]; then
  nft -f - <<NFT
table inet aweborn_agents {
  chain output {
    type filter hook output priority 0; policy accept;
    oifname "lo" tcp dport $PORT meta skuid { $uids } reject with tcp reset
  }
}
NFT
fi
# The same database also answers on a socket in /tmp that anyone may open. The
# setting in postgresql.conf closes it at the next start; this closes it now.
if [[ -S /tmp/.s.PGSQL.$PORT ]]; then chmod 700 "/tmp/.s.PGSQL.$PORT"; fi
