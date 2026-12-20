#!/usr/bin/env bash
# Creates the rclone remote the agents write through: `aweborn-write`.
# It signs in as Alex with Google's drive.file permission ("only files this app created"),
# through an OAuth client of Aweborn's own (rclone's shared one is rate-limited by Google).
#
# Usage: drive-write-setup.sh <path to the OAuth client JSON downloaded from Google Cloud>
# Prints a local sign-in link and waits for Alex to approve it in a browser on the same machine.
# Shows no secret: the client JSON is read here and deleted, and the token goes only into
# ~/.config/rclone/rclone.conf (readable by this user only).
set -euo pipefail
f="${1:?path to the OAuth client JSON}"
id=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d["installed"]["client_id"])' "$f")
secret=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d["installed"]["client_secret"])' "$f")
rclone config create aweborn-write drive scope drive.file client_id "$id" client_secret "$secret" > /dev/null
rm -f "$f"
chmod 600 ~/.config/rclone/rclone.conf
echo "WRITE-REMOTE-DONE"
