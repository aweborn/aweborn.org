#!/usr/bin/python3 -I
"""One-time sign-in that lets Stief read, and only read, the mail under one label of Alex's Gmail.

On the operations server, as root, from root's own copy of the repository:

  sudo aweborn-gmail-auth <Alex's Gmail address> [--label aweborn] [--label another]

It prints a local link. Open it in a browser that reaches this machine's port 53684
(from Alex's Mac:  ssh -L 53684:127.0.0.1:53684 ubuntu@aweborn-ops ), choose Alex's
account and approve. That approval is Alex's own click; nobody does it for him.
If the browser cannot reach the port, the page after the approval fails to load:
paste that page's address into this terminal instead.

What is asked for, and nothing else:
- `gmail.readonly`: "View your email messages and settings". It cannot send, delete,
  change or label anything. Google has no narrower permission for reading one label,
  so this permission covers the whole mailbox, and the limit to the label is kept on
  this machine: the sign-in is saved for the Linux user aweborn-gmail alone, and the
  only program that uses it (gmail-read) shows nothing outside the labels named here.

Checks before anything is saved: Google granted exactly that one permission; the
account that approved is the address given on the command line; each label exists.

Uses the OAuth client already stored for Drive writing (rclone remote `aweborn-write`),
as the calendar sign-in does. The sign-in goes to /var/lib/aweborn-gmail/connection.json
and is never printed. To cut it off: Alex's Google Account -> Security -> third-party
access, or delete that file. To change the labels: run this again.

Design: docs/operations/staff-gmail.md.
"""
import argparse, configparser, datetime, http.server, json, os, pwd, re, secrets, select, sys
import urllib.error, urllib.parse, urllib.request

SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
PORT = 53684
REDIRECT = f"http://127.0.0.1:{PORT}/"
USER = "aweborn-gmail"
RCLONE = "/home/aweborn/.config/rclone/rclone.conf"
API = "https://gmail.googleapis.com/gmail/v1/users/me"


def client():
    cfg = configparser.ConfigParser()
    cfg.read(RCLONE)
    try:
        sec = cfg["aweborn-write"]
        return sec["client_id"], sec["client_secret"]
    except KeyError:
        sys.exit("No OAuth client found in the rclone remote aweborn-write (ops/server/drive-write-setup.sh makes it).")


def api(token, path):
    req = urllib.request.Request(API + path, headers={"Authorization": "Bearer " + token})
    try:
        return json.load(urllib.request.urlopen(req, timeout=30))
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")
        if e.code == 403 and "has not been used" in detail:
            sys.exit("The Gmail API is not turned on for the Google Cloud project `aweborn` (APIs & Services -> Library -> Gmail API -> Enable). Nothing was saved.")
        sys.exit(f"Gmail answered {e.code}. Nothing was saved.")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("address", help="the Gmail address that must be the one approving")
    ap.add_argument("--label", action="append", help="a Gmail label Stief may read (default: aweborn). Repeat for more")
    args = ap.parse_args()
    labels = args.label or ["aweborn"]
    for name in labels:
        if not re.fullmatch(r"[^\x00-\x1f]{1,100}", name):
            sys.exit("A label is plain text of at most 100 characters.")
    if os.geteuid() != 0:
        sys.exit("Run with sudo: the sign-in is saved where no agent can read it.")
    try:
        who = pwd.getpwnam(USER)
    except KeyError:
        sys.exit(f"The user {USER} does not exist yet: sudo aweborn-setup")
    cid, csecret = client()             # read as root; the file belongs to the user aweborn
    # From here on, not root: only the user that will own the sign-in.
    os.setgroups([]); os.setgid(who.pw_gid); os.setuid(who.pw_uid)
    os.umask(0o077)
    state = secrets.token_urlsafe(16)
    result = {}
    target = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
        "client_id": cid, "redirect_uri": REDIRECT, "response_type": "code", "scope": SCOPE,
        "access_type": "offline", "prompt": "consent", "state": state, "login_hint": args.address})

    def take(query):
        q = urllib.parse.parse_qs(query)
        if q.get("state", [""])[0] != state:
            return False
        result["code"] = q.get("code", [""])[0]
        result["error"] = q.get("error", [""])[0]
        return True

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            url = urllib.parse.urlparse(self.path)
            if url.path == "/go":
                self.send_response(302); self.send_header("Location", target); self.end_headers(); return
            if not take(url.query):
                self.send_response(400); self.end_headers(); self.wfile.write(b"State does not match. Start again."); return
            self.send_response(200); self.send_header("Content-Type", "text/html"); self.end_headers()
            self.wfile.write(b"<h1>Approved</h1><p>Go back to the terminal: it checks the account and the label before it saves anything. You can close this tab.</p>"
                             if result["code"] else b"<h1>Not approved</h1><p>Nothing was saved.</p>")

    server = http.server.HTTPServer(("127.0.0.1", PORT), Handler)
    print(f"OAuth client: {cid[:12]}... (the same one the calendar uses)\n"
          f"Open this link in a browser that reaches this machine's port {PORT}:\n  http://127.0.0.1:{PORT}/go\n"
          "Google will ask for ONE permission: view your email messages and settings. If it asks for anything else, do not approve.\n"
          "If the page after the approval does not load, paste its whole address here and press Enter.\nWaiting for approval...", flush=True)
    while "code" not in result:
        ready, _, _ = select.select([server, sys.stdin], [], [])
        if server in ready:
            server.handle_request()
        if sys.stdin in ready:
            line = sys.stdin.readline()
            if not line:
                sys.exit("Input closed before an approval arrived. Nothing was saved.")
            if line.strip() and not take(urllib.parse.urlparse(line.strip()).query):
                print("That address does not belong to this sign-in (the state does not match). Still waiting...", flush=True)
    server.server_close()
    if not result["code"]:
        sys.exit(f"Not approved ({result['error'] or 'no code'}). Nothing was saved.")
    data = urllib.parse.urlencode({"code": result["code"], "client_id": cid, "client_secret": csecret,
                                   "redirect_uri": REDIRECT, "grant_type": "authorization_code"}).encode()
    try:
        tok = json.load(urllib.request.urlopen(urllib.request.Request("https://oauth2.googleapis.com/token", data=data), timeout=30))
    except urllib.error.HTTPError as e:
        sys.exit(f"Google refused the approval code ({e.code}). Nothing was saved. Start again.")
    if "refresh_token" not in tok:
        sys.exit("Google returned no lasting sign-in. Remove the app's access in the Google Account and run this again.")
    if tok.get("scope", "").split() != [SCOPE]:
        sys.exit("Google granted something other than read-only Gmail alone. Nothing was saved.")
    got = (api(tok["access_token"], "/profile").get("emailAddress") or "").lower()
    if got != args.address.strip().lower():
        sys.exit("The account that approved is not the address given on the command line. Nothing was saved. "
                 "Remove the app's access in that Google Account, and start again with Alex's account.")
    have = {lab["name"].lower(): lab for lab in api(tok["access_token"], "/labels").get("labels", []) if lab.get("type") == "user"}
    missing = [n for n in labels if n.lower() not in have]
    if missing:
        sys.exit("No label named " + ", ".join(repr(m) for m in missing) + " in that mailbox. Make it in Gmail, put mail under it, and run this again. Nothing was saved.")
    path = os.path.join(who.pw_dir, "connection.json")
    fd = os.open(path + ".new", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump({"client_id": cid, "client_secret": csecret, "refresh_token": tok["refresh_token"], "scope": SCOPE,
                   "address": got, "labels": labels, "connected": datetime.date.today().isoformat()}, f)
    os.replace(path + ".new", path)
    for n in labels:
        d = api(tok["access_token"], "/labels/" + urllib.parse.quote(have[n.lower()]["id"], safe=""))
        print(f'  label "{have[n.lower()]["name"]}": {d.get("messagesTotal", "?")} messages')
    print("GMAIL-AUTH-DONE (read-only sign-in saved for the user aweborn-gmail; nothing secret was printed)")
    print("Check it as Stief would:  sudo -u aweborn /srv/aweborn/aweborn.org/ops/tools/staff-gmail status")


if __name__ == "__main__":
    main()
