#!/usr/bin/env bash
# Makes the GitHub App an agent works through, and puts the App's key on the
# operations server without the key touching this Mac's disk or anyone's screen.
# Run on Alex's Mac, with the Tailnet up and `gh` signed in as an owner of the
# organization:
#
#   infra/github/create-agent-app.sh engineering
#       Makes the App. GitHub's own pages ask you twice: "Create", then "Install".
#   infra/github/create-agent-app.sh engineering --key-file ~/Downloads/<name>.private-key.pem
#       Puts a NEW key in place (after a rebuild of the server, or if the key may
#       have leaked): make it on the App's page ("Generate a private key"), then
#       run this. The file is deleted from this Mac once the server has it.
#       On a rebuilt server the App's numbers are gone too (they were root's and
#       are in no backup); this form reads them from GitHub and writes them again.
#   infra/github/create-agent-app.sh engineering --finish
#       Finishes a first run that stopped after the App was made and its key
#       stored (it stops when the App is left installed on every repository):
#       checks what the App is installed on, records its numbers, proves a token.
#
# What the first form does (docs/operations/engineering-setup.md -> Identity;
# ops/server/README.md -> "GitHub for an agent"):
#   1. Your browser opens GitHub's "Create GitHub App" page for the organization,
#      filled in from this script: the name, no webhook, Contents and Pull
#      requests (read and write), installable by the organization only.
#      Nothing exists until you press Create.
#   2. GitHub then gives this script the new App's key, once. It goes straight to
#      the server over SSH, into a file only root can read. It is never written
#      to this Mac and never printed.
#   3. Your browser opens the App's install page. Choose "Only select
#      repositories", pick the repository, press Install. The page offers "All
#      repositories" first. The script reads back which one was chosen, and if it
#      was "All" it opens the page to change it and waits until it is changed.
#   4. The script records the App's numbers on the server, has the server set the
#      agent's git name, and asks for one token as the agent to show it works.
#
# The App's other two secrets (a client secret, which this App never uses, and
# no webhook secret, because it has no webhook) are dropped unread.
set -euo pipefail
cd "$(dirname "$0")/../.."
. infra/ops-common.sh                      # say, die, tssh
ROLE="${1:?usage: infra/github/create-agent-app.sh <role> [--key-file <path> | --finish]}"; shift
[[ "$ROLE" =~ ^[a-z][a-z0-9-]{0,40}$ ]] || die "'$ROLE' is not a role name"
ORG="${AWEBORN_GH_ORG:-aweborn}"
REPO_NAME="${AWEBORN_GH_REPO_NAME:-aweborn.org}"
APP_NAME="${AWEBORN_APP_NAME:-aweborn}"    # Alex, 2026-12-22: "just aweborn is fine"
SERVER="${AWEBORN_OPS_HOST:-aweborn-ops}"
WEB="${AWEBORN_GH_WEB:-https://github.com}"; API="${AWEBORN_GH_API:-https://api.github.com}"   # the two variables are for the tests
OPEN="${AWEBORN_OPEN:-open}"
DIR=/etc/aweborn/github-app
on_server() { tssh "ubuntu@$SERVER" "$@"; }

for t in python3 curl gh ssh; do command -v "$t" >/dev/null || die "this needs $t"; done
on_server "test -x /usr/local/lib/aweborn-agents/github-token.sh && sudo test -d $DIR" < /dev/null \
  || die "the server is not ready for a GitHub App (or cannot be reached). On it, once: sudo aweborn-setup"

try_token() {
  say "asking for one token as agent-$ROLE, and what it can see"
  on_server "sudo -u agent-$ROLE -H bash -c 'cd /tmp && t=\$(sudo -n /usr/local/lib/aweborn-agents/github-token.sh) && GH_TOKEN=\$t gh api installation/repositories --jq \".repositories[] | .full_name + \\\"  push: \\\" + (.permissions.push | tostring)\"'" < /dev/null \
    || die "the agent could not get a working token. On the server: sudo aweborn-selftest $ROLE"
}

# Finds the App by its name among the Apps installed on the organization and
# prints "<app id> <installation id> <slug>". None of the three is a secret.
find_app() {
  local slug="${AWEBORN_APP_SLUG:-}"
  if [[ -z "$slug" ]]; then slug="$(printf %s "$APP_NAME" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9][^a-z0-9]*/-/g')"; fi
  gh api --paginate "orgs/$ORG/installations" --jq ".installations[] | select(.app_slug == \"$slug\") | \"\(.app_id) \(.id) \(.app_slug)\"" | sed -n 1p
}
# Writes the App's numbers on the server and has the server give the agent its
# git name. Arguments: app id, installation id, slug.
write_settings() {
  local bot_id
  bot_id="$(gh api "users/$3%5Bbot%5D" --jq .id)" || bot_id=""
  [[ "$bot_id" =~ ^[0-9]+$ ]] || die "could not find the App's own user ($3[bot]) on GitHub"
  printf 'APP_ID=%s\nINSTALLATION_ID=%s\nREPO=%s\nBOT_NAME=%s[bot]\nBOT_ID=%s\n' "$1" "$2" "$REPO_NAME" "$3" "$bot_id" \
    | on_server "sudo install -o root -g root -m 600 /dev/stdin $DIR/$ROLE.env"
  on_server "sudo aweborn-setup 2>&1 | grep -E 'commits as|git identity|refusing' || true" < /dev/null
}
# What an installation reaches: "selected" (the repositories picked on its page) or "all".
reach_of() { gh api --paginate "orgs/$ORG/installations" --jq ".installations[] | select(.id == $1) | .repository_selection" 2>/dev/null | sed -n 1p || true; }
# GitHub's install page offers "All repositories" first. Left like that, the App's
# key can reach every repository of the organization, the ones made later too.
# Nothing on the server shows it: the agent's token is limited to this repository
# either way, because github-token.sh asks for that. It happened on 2026-12-23 and
# was found by reading the installation itself. So: read it, and do not go on
# until it says "selected". Argument: installation id.
need_narrow() {
  local reach page="$WEB/organizations/$ORG/settings/installations/$1"
  reach="$(reach_of "$1")"
  if [[ "$reach" == selected ]]; then echo "the App is installed on selected repositories only"; return 0; fi
  [[ "$reach" == all ]] || die "could not read what the App is installed on (gh must be signed in as an owner of $ORG)"
  echo "The App is installed on ALL repositories of $ORG. It must reach $REPO_NAME only."
  echo "Your browser: Repository access -> Only select repositories -> $REPO_NAME -> Save"
  "$OPEN" "$page" >/dev/null 2>&1 || echo "open: $page"
  for _ in $(seq 1 "${AWEBORN_NARROW_TRIES:-300}"); do
    sleep "${AWEBORN_NARROW_SLEEP:-3}"
    if [[ "$(reach_of "$1")" == selected ]]; then echo "now on selected repositories only"; return 0; fi
  done
  die "the App still reaches every repository of $ORG. Change it at $page, then run: infra/github/create-agent-app.sh $ROLE --finish"
}

if [[ "${1:-}" == --key-file ]]; then
  f="${2:?--key-file needs the path of the .pem file}"
  [[ -f "$f" ]] || die "no file at $f"
  grep -q -e '-----BEGIN [A-Z ]*PRIVATE KEY-----' "$f" || die "$f does not look like a private key"
  found=""
  if ! on_server "sudo test -f $DIR/$ROLE.env" < /dev/null; then
    # A rebuilt server. Before anything is written, make sure the App can be found.
    say "the server has no settings for $ROLE: looking the App \"$APP_NAME\" up on GitHub"
    found="$(find_app)" || die "could not list the Apps installed on $ORG (gh must be signed in as an owner of the organization)"
    [[ -n "$found" ]] || die "no App named \"$APP_NAME\" is installed on $ORG (see $WEB/organizations/$ORG/settings/installations). If it was never made, run this without --key-file."
    read -r app_id inst_id slug <<<"$found"
    [[ "$app_id" =~ ^[0-9]+$ && "$inst_id" =~ ^[0-9]+$ && "$slug" =~ ^[A-Za-z0-9-]+$ ]] || die "could not read the App's numbers from GitHub"
    echo "found: $slug (App id $app_id, installation id $inst_id)"
    need_narrow "$inst_id"
  fi
  say "putting the new key on $SERVER (root only)"
  on_server "sudo install -o root -g root -m 400 /dev/stdin $DIR/$ROLE.pem" < "$f"
  if [[ -n "$found" ]]; then write_settings "$app_id" "$inst_id" "$slug"; fi
  rm -f "$f" && echo "deleted $f from this Mac"
  try_token
  echo "Done. Delete the OLD key on the App's page if it is still listed there."
  exit 0
fi
if [[ "${1:-}" == --finish ]]; then
  on_server "sudo test -e $DIR/$ROLE.pem" < /dev/null || die "the server holds no key for $ROLE. Make one on the App's page (\"Generate a private key\") and use --key-file."
  found="$(find_app)" || die "could not list the Apps installed on $ORG (gh must be signed in as an owner of the organization)"
  [[ -n "$found" ]] || die "no App named \"$APP_NAME\" is installed on $ORG (see $WEB/organizations/$ORG/settings/installations)"
  read -r app_id inst_id slug <<<"$found"
  [[ "$app_id" =~ ^[0-9]+$ && "$inst_id" =~ ^[0-9]+$ && "$slug" =~ ^[A-Za-z0-9-]+$ ]] || die "could not read the App's numbers from GitHub"
  echo "found: $slug (App id $app_id, installation id $inst_id)"
  need_narrow "$inst_id"
  say "the App's numbers on $SERVER, and the agent's git name"
  write_settings "$app_id" "$inst_id" "$slug"
  try_token
  echo "Done. $slug[bot] can open pull requests on $ORG/$REPO_NAME from the server, as agent-$ROLE."
  exit 0
fi
[[ $# -eq 0 ]] || die "unknown argument: $1"

me="$(gh api user --jq .login)" || die "gh is not signed in (gh auth login)"
on_server "sudo test -e $DIR/$ROLE.pem" < /dev/null && die "the server already holds a key for $ROLE. To replace it use --key-file; to start over, delete the App on GitHub and $DIR/$ROLE.* on the server first."
echo "Signed in to GitHub as $me. The App \"$APP_NAME\" will belong to the organization $ORG and reach only $ORG/$REPO_NAME."

say "1/4 your browser: GitHub's Create page (press Create there)"
# One program does the part that handles the key, so the key only ever exists in
# its memory: it serves the form, waits for GitHub to send you back with a code,
# trades the code for the App, and pipes the key into ssh. It prints the App's
# numbers, which are not secret.
# (Written to a file first, not fed to python inside $( ): the bash 3.2 that macOS
# ships misreads quotes and brackets of a here-document in there. The file holds
# the program only, no secret.)
prog="$(mktemp)"; trap 'rm -f "$prog"' EXIT
cat > "$prog" <<'PY'
import html, http.server, json, secrets, subprocess, sys, threading, urllib.parse
org, name, web, api, opener, server, keypath = sys.argv[1:8]
state = secrets.token_urlsafe(24)
got = {}
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def page(self, code, text):
        body = ("<!doctype html><meta charset=utf-8><title>Aweborn</title><body style='font:16px system-ui;margin:3em'>" + text).encode()
        self.send_response(code); self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        u = urllib.parse.urlparse(self.path); q = urllib.parse.parse_qs(u.query)
        if u.path == "/":
            manifest = {
                "name": name, "url": "https://aweborn.org",
                "description": "An agent of Aweborn. It opens pull requests on this organization's repository and is run from the organization's own server.",
                "hook_attributes": {"url": "https://aweborn.org/", "active": False},
                "redirect_url": "http://127.0.0.1:%d/done" % self.server.server_port,
                "public": False, "default_events": [],
                "default_permissions": {"contents": "write", "pull_requests": "write", "metadata": "read"},
            }
            action = "%s/organizations/%s/settings/apps/new?state=%s" % (web, urllib.parse.quote(org), state)
            self.page(200, "<p>Sending you to GitHub to create the App <b>%s</b> for <b>%s</b>&hellip;</p>"
                "<form id=f method=post action='%s'><input type=hidden name=manifest value='%s'><button>Continue to GitHub</button></form>"
                "<script>document.getElementById('f').submit()</script>" % (html.escape(name), html.escape(org), html.escape(action, quote=True), html.escape(json.dumps(manifest), quote=True)))
        elif u.path == "/done":
            if q.get("state", [""])[0] != state or not q.get("code"):
                self.page(400, "<p>This did not come from the page this script opened. Nothing was done.</p>"); return
            got["code"] = q["code"][0]
            self.page(200, "<p><b>The App exists.</b> Go back to the terminal; this tab can be closed.</p>")
            threading.Thread(target=self.server.shutdown, daemon=True).start()
        else:
            self.page(404, "<p>Nothing here.</p>")
srv = http.server.HTTPServer(("127.0.0.1", 0), H)
url = "http://127.0.0.1:%d/" % srv.server_port
print("If the browser does not open, go to: " + url, file=sys.stderr, flush=True)
subprocess.Popen([opener, url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
timer = threading.Timer(900, srv.shutdown); timer.daemon = True; timer.start()
srv.serve_forever(); timer.cancel(); srv.server_close()
if "code" not in got: sys.exit("no answer from GitHub in 15 minutes. Nothing was created unless you pressed Create; if you did, delete the App on GitHub and start again.")
r = subprocess.run(["curl", "-sS", "-m", "30", "-X", "POST", "-H", "Accept: application/vnd.github+json",
                    "%s/app-manifests/%s/conversions" % (api, urllib.parse.quote(got["code"], safe=""))], capture_output=True)
try: app = json.loads(r.stdout)
except Exception: app = {}
pem = app.get("pem")
if r.returncode != 0 or not pem or not app.get("id"):
    sys.exit("GitHub did not hand over the new App: %s. If the App now exists on GitHub, delete it there and start again; its key was not received." % (app.get("message") or r.stderr.decode(errors="replace")[:200] or "no message"))
put = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=/dev/null", "-o", "LogLevel=ERROR",
                      "ubuntu@" + server, "sudo install -o root -g root -m 400 /dev/stdin " + keypath], input=pem.encode(), capture_output=True)
if put.returncode != 0:
    sys.exit("the App %s was created, but its key did not reach the server (%s). The key is gone with this program: on the App's page press 'Generate a private key', then run this script with --key-file." % (app.get("html_url", ""), put.stderr.decode(errors="replace")[:200]))
slug = app.get("slug") or (app.get("html_url") or "").rstrip("/").rsplit("/", 1)[-1]
print("APP_ID=%d" % app["id"]); print("SLUG=%s" % slug); print("HTML_URL=%s" % app.get("html_url", ""))
PY
result="$(python3 "$prog" "$ORG" "$APP_NAME" "$WEB" "$API" "$OPEN" "$SERVER" "$DIR/$ROLE.pem")" || die "the App was not set up (see the line above)"
APP_ID="$(sed -n 's/^APP_ID=//p' <<<"$result")"; SLUG="$(sed -n 's/^SLUG=//p' <<<"$result")"; HTML_URL="$(sed -n 's/^HTML_URL=//p' <<<"$result")"
[[ "$APP_ID" =~ ^[0-9]+$ && "$SLUG" =~ ^[A-Za-z0-9-]+$ ]] || die "could not read the new App's id and name"
echo "created: $HTML_URL (App id $APP_ID). Its key is on $SERVER, root only."

say "2/4 your browser: the App's install page (Only select repositories -> $REPO_NAME -> Install)"
"$OPEN" "$WEB/apps/$SLUG/installations/new" >/dev/null 2>&1 || echo "open: $WEB/apps/$SLUG/installations/new"
INSTALLATION_ID=""
for _ in $(seq 1 300); do
  INSTALLATION_ID="$(gh api "orgs/$ORG/installations" --jq ".installations[] | select(.app_id == $APP_ID) | .id" 2>/dev/null | sed -n 1p || true)"
  [[ -n "$INSTALLATION_ID" ]] && break
  sleep 3
done
[[ "$INSTALLATION_ID" =~ ^[0-9]+$ ]] || die "did not see the App installed within 15 minutes. Install it, then finish by hand: ops/server/README.md -> GitHub for an agent."
echo "installed (installation id $INSTALLATION_ID)"
need_narrow "$INSTALLATION_ID"

say "3/4 the App's numbers on $SERVER, and the agent's git name"
write_settings "$APP_ID" "$INSTALLATION_ID" "$SLUG"

say "4/4 proof"
try_token
echo
echo "Done. $SLUG[bot] can open pull requests on $ORG/$REPO_NAME from the server, as agent-$ROLE."
echo "Its key can be replaced at any time: \"Generate a private key\" on the App's page, then this script with --key-file (ops/server/README.md -> GitHub for an agent)."
