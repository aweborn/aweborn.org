#!/usr/bin/env python3
"""One-time sign-in that lets the agents keep an Aweborn calendar, and its Meet rooms, in Alex's Google account.

Run on the operations server as the user `aweborn`:   ops/server/calendar-auth.py
It prints a local link. Open it in a browser ON THE SERVER, choose Alex's account, approve.

What is asked for, and nothing else:
- `calendar.app.created`: "Make secondary Google calendars, and see, create, change, and delete
  events on them." It cannot see or change Alex's own calendar or any calendar this app did not create.
- `meetings.space.created`: create Google Meet rooms, and read the records (including the
  transcript) of meetings held in rooms this app created. It cannot read any other meeting.

Uses the OAuth client already stored for Drive writing (rclone remote `aweborn-write`), so no
new secret is handled. The token goes to ~/.config/aweborn/calendar-token.json (this user only)
and is never printed. To cut it off: Alex's Google Account → Security → third-party access.
"""
import configparser, http.server, json, os, secrets, sys, urllib.parse, urllib.request

SCOPES = [
    "https://www.googleapis.com/auth/calendar.app.created",
    "https://www.googleapis.com/auth/meetings.space.created",
]
SCOPE = " ".join(SCOPES)
PORT = 53683
REDIRECT = f"http://127.0.0.1:{PORT}/"
TOKEN_FILE = os.path.expanduser("~/.config/aweborn/calendar-token.json")


def client():
    cfg = configparser.ConfigParser()
    cfg.read(os.path.expanduser("~/.config/rclone/rclone.conf"))
    try:
        sec = cfg["aweborn-write"]
        return sec["client_id"], sec["client_secret"]
    except KeyError:
        sys.exit("No OAuth client found in the rclone remote aweborn-write; run ops/server/drive-write-setup.sh first")


def main():
    cid, csecret = client()
    state = secrets.token_urlsafe(16)
    result = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            url = urllib.parse.urlparse(self.path)
            q = urllib.parse.parse_qs(url.query)
            if url.path == "/go":
                target = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
                    "client_id": cid, "redirect_uri": REDIRECT, "response_type": "code", "scope": SCOPE,
                    "access_type": "offline", "prompt": "consent", "state": state})
                self.send_response(302); self.send_header("Location", target); self.end_headers(); return
            if q.get("state", [""])[0] != state:
                self.send_response(400); self.end_headers(); self.wfile.write(b"State does not match. Start again."); return
            result["code"] = q.get("code", [""])[0]
            result["error"] = q.get("error", [""])[0]
            self.send_response(200); self.send_header("Content-Type", "text/html"); self.end_headers()
            self.wfile.write(b"<h1>Success!</h1><p>The Aweborn calendar connection is approved. You can close this tab.</p>"
                             if result["code"] else b"<h1>Not approved</h1><p>Nothing was saved.</p>")

    server = http.server.HTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Open this link in a browser on this machine:\n  http://127.0.0.1:{PORT}/go\nWaiting for approval...", flush=True)
    while "code" not in result:
        server.handle_request()
    if not result["code"]:
        sys.exit(f"Not approved ({result['error'] or 'no code'}). Nothing was saved.")
    data = urllib.parse.urlencode({"code": result["code"], "client_id": cid, "client_secret": csecret,
                                   "redirect_uri": REDIRECT, "grant_type": "authorization_code"}).encode()
    tok = json.load(urllib.request.urlopen(urllib.request.Request("https://oauth2.googleapis.com/token", data=data)))
    if "refresh_token" not in tok:
        sys.exit("Google returned no refresh token. Remove the app's access in the Google Account and run this again.")
    missing = [x.rsplit("/", 1)[1] for x in SCOPES if x not in tok.get("scope", "").split()]
    if missing:
        sys.exit("Not every permission was granted (a box may have been left unticked): " + ", ".join(missing) + ". Nothing was saved.")
    os.makedirs(os.path.dirname(TOKEN_FILE), mode=0o700, exist_ok=True)
    old = {}
    if os.path.exists(TOKEN_FILE):
        old = json.load(open(TOKEN_FILE))
    fd = os.open(TOKEN_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump({"refresh_token": tok["refresh_token"], "scope": SCOPE, "calendar_id": old.get("calendar_id")}, f)
    print("CALENDAR-AUTH-DONE (token saved; nothing secret was printed)")


if __name__ == "__main__":
    main()
