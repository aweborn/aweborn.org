#!/usr/bin/env bash
# Prints how many agents, tasks, routines and secrets this server's Paperclip
# holds, as one line of JSON. Read-only. Used by infra/test-ops-rebuild.sh.
set -euo pipefail
export PATH="$HOME/.local/bin:/usr/local/bin:${PATH:-/usr/bin:/bin}"
payload="$(paperclipai --version 2>/dev/null | sed -n 's/.*payload \([^)]*\)).*/\1/p' | tail -1)"
[[ -d "$payload" ]] || payload="$HOME/.paperclip/cli"
exec node "$(dirname "$0")/pgtool.mjs" "$payload" counts
