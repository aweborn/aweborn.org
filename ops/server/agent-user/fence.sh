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
# The same database also answers on a socket in /tmp that anyone may open. A line
# in its postgresql.conf closes it at every start (written as Paperclip's own user:
# root does not write into a folder another user controls); the chmod closes it now.
conf=/home/aweborn/.paperclip/instances/default/db/postgresql.conf
line='unix_socket_permissions = 0700    # ops/server/agent-user/fence.sh: only the user aweborn may connect'
runuser -u aweborn -- /bin/sh -c 'test -f "$1" && ! grep -q "^unix_socket_permissions" "$1" && printf "%s\n" "$2" >> "$1"; exit 0' sh "$conf" "$line"
if [[ -S /tmp/.s.PGSQL.$PORT ]]; then chmod 700 "/tmp/.s.PGSQL.$PORT"; fi
