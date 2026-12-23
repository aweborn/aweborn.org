#!/usr/bin/env bash
# aweborn-agents github-token: prints a GitHub token, good for about an hour,
# for the agent user that calls it.
#
# Run through sudo by an agent's own Linux user, with no arguments:
#   sudo -n /usr/local/lib/aweborn-agents/github-token.sh
# as-agent.sh does that at the start of a run and puts the result in GH_TOKEN.
#
# Why root: the token comes from trading the GitHub App's private key, and that
# key must not be readable by the agent (code it runs, an install script, say,
# could take a key and keep using it from anywhere) nor by the user aweborn
# (four agents still share that user). Root reads the key; the agent gets only
# the short token. A stolen token stops working within the hour.
#
# What it needs, all owned by root (ops/server/README.md -> "GitHub for an agent"):
#   /etc/aweborn/github-app/<role>.env   APP_ID=... INSTALLATION_ID=... REPO=aweborn.org
#   /etc/aweborn/github-app/<role>.pem   the App's private key, mode 400
# No file for the caller's role: prints nothing, exit 3. The run goes on without
# a token and the agent cannot push.
#
# It trusts nothing from its caller: no arguments, sudo has reset the
# environment, the role comes from SUDO_USER, every program has its full path.
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
DIR="${AWEBORN_GITHUB_APP_DIR:-/etc/aweborn/github-app}"      # the variable is for the tests; sudo drops it
API="${AWEBORN_GITHUB_API:-https://api.github.com}"

[[ $# -eq 0 ]] || { echo "github-token: takes no arguments" >&2; exit 2; }
caller="${SUDO_USER:-}"
[[ "$caller" =~ ^agent-[a-z][a-z0-9-]{0,40}$ ]] || { echo "github-token: for an agent's user, through sudo" >&2; exit 2; }
role="${caller#agent-}"
conf="$DIR/$role.env"; key="$DIR/$role.pem"
[[ -f "$conf" && -f "$key" ]] || exit 3

# The settings file is data, not a script: three known names, simple values.
APP_ID=""; INSTALLATION_ID=""; REPO=""
while IFS='=' read -r name value; do
  case "$name" in
    APP_ID)          [[ "$value" =~ ^[0-9]{1,20}$ ]] && APP_ID="$value" ;;
    INSTALLATION_ID) [[ "$value" =~ ^[0-9]{1,20}$ ]] && INSTALLATION_ID="$value" ;;
    REPO)            [[ "$value" =~ ^[A-Za-z0-9._-]{1,100}$ ]] && REPO="$value" ;;
  esac
done < "$conf"
[[ -n "$APP_ID" && -n "$INSTALLATION_ID" && -n "$REPO" ]] || { echo "github-token: $conf needs APP_ID, INSTALLATION_ID and REPO" >&2; exit 4; }

# 1. A signed note saying "I am App <id>", valid for nine minutes (GitHub's limit is ten).
b64url() { /usr/bin/openssl base64 -A | /usr/bin/tr '+/' '-_' | /usr/bin/tr -d '='; }
now="$(/usr/bin/date +%s)"
head="$(printf '{"alg":"RS256","typ":"JWT"}' | b64url)"
body="$(printf '{"iat":%d,"exp":%d,"iss":"%s"}' "$((now - 60))" "$((now + 540))" "$APP_ID" | b64url)"
sig="$(printf '%s.%s' "$head" "$body" | /usr/bin/openssl dgst -sha256 -sign "$key" -binary | b64url)"
jwt="$head.$body.$sig"

# 2. Trade it for a token limited to one repository and to what a pull request needs.
ask="$(printf '{"repositories":["%s"],"permissions":{"contents":"write","pull_requests":"write"}}' "$REPO")"
out="$(/usr/bin/curl -sS -m 20 -X POST \
  -H "Authorization: Bearer $jwt" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" \
  "$API/app/installations/$INSTALLATION_ID/access_tokens" -d "$ask")" \
  || { echo "github-token: could not reach GitHub" >&2; exit 5; }
token="$(/usr/bin/jq -r '.token // empty' <<<"$out" 2>/dev/null || true)"
if [[ -z "$token" ]]; then
  # GitHub's own words say why (a wrong id, a removed key, the App not installed). They hold no secret.
  why="$(/usr/bin/jq -r '.message // "no message"' <<<"$out" 2>/dev/null || true)"
  echo "github-token: GitHub gave no token: ${why:0:200}" >&2
  exit 6
fi
/usr/bin/logger -t aweborn-github-token "token issued for $caller (repository $REPO, about an hour)" 2>/dev/null || true
printf '%s\n' "$token"
