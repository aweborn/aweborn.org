#!/usr/bin/env bash
# Replace the admin SSH key: the Lightsail default key of the Aweborn account,
# kept as ~/keys/AWEBORN_VPS_ADMIN_SSH_KEY.pem (CONFIG.md). Run it when that key
# may have been seen by anyone else, or just to renew it.
#
#   infra/rotate-admin-ssh-key.sh            # do it
#   infra/rotate-admin-ssh-key.sh --check    # look only: says what it would do, changes nothing
#
# Run it on a computer that is on the Tailnet and signed in to the Aweborn AWS
# account (aws sso login). What it does, in order. It stops at the first failure,
# and the old key is never taken off a server before the new one is on it.
#
#   1. Checks it can reach every server and the right AWS account.
#   2. In Lightsail, deletes the account's default key and asks for a new one.
#      (Running servers are not touched by this: they still hold the old public key.)
#   3. Adds the new public key to ubuntu's authorized_keys on each server, checks
#      it is there, and logs in with it.
#   4. Removes the old public key from each server and checks it is gone.
#   5. Puts the new private key in the keys folder (and in ~/.ssh/lightsail-default.pem
#      if that copy exists), then deletes the old private key file.
#
# It can be run again after a failure: it picks up where it stopped.
#
# Servers: $SERVERS, default "ubuntu@aweborn-vps ubuntu@aweborn-ops" (Tailnet names).
# A server is reached with the current key; if that is refused, with the new key
# from an earlier run, then with plain `ssh` (Tailscale SSH), so a server that
# already lost the old key can still be finished.
# The CI keys in authorized_keys (deploy, backup) are left alone.
#
# Keys folder: $AWEBORN_KEYS_DIR, else ~/keys. Needs: aws, ssh, ssh-keygen, jq.
set -euo pipefail
umask 077

CHECK=0
case "${1:-}" in
  "") ;;
  --check) CHECK=1 ;;
  *) echo "usage: $0 [--check]" >&2; exit 1 ;;
esac

KDIR="${AWEBORN_KEYS_DIR:-$HOME/keys}"
KEY="$KDIR/AWEBORN_VPS_ADMIN_SSH_KEY.pem"
NEW="$KEY.new"
COPY="$HOME/.ssh/lightsail-default.pem"
EXPECT_ACCOUNT="${EXPECT_ACCOUNT:-285037497167}"
read -r -a SERVER_LIST <<<"${SERVERS:-ubuntu@aweborn-vps ubuntu@aweborn-ops}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new)

die() { echo "STOPPED: $*" >&2; exit 1; }
say() { echo "• $*"; }

for tool in aws ssh ssh-keygen jq; do command -v "$tool" >/dev/null || die "$tool is not installed"; done
[[ -d "$KDIR" ]] || die "keys folder not found: $KDIR (set AWEBORN_KEYS_DIR)"
[[ -s "$KEY" ]] || die "no admin key at $KEY"

# The public half of a private key file, as "type blob" (no comment)
pub_of() { ssh-keygen -y -f "$1" | awk '{print $1" "$2}'; }
# Lightsail hands keys back as text; older CLIs base64 them. Take either.
as_text() { if [[ "$1" == -----BEGIN* || "$1" == ssh-* ]]; then printf '%s\n' "$1"; else printf '%s' "$1" | base64 -d; fi; }

OLD_PUB="$(pub_of "$KEY")" || die "can't read $KEY"
OLD_BLOB="${OLD_PUB#* }"

# ── 1. Reach everything ───────────────────────────────────────────────
# How each server was reached: "key" (the current key), "new" (the new key from an earlier
# run) or "plain" (Tailscale SSH). Kept as "server=how" lines: macOS ships bash 3.2, which
# has no associative arrays.
HOW=""
how_of() { printf '%s\n' "$HOW" | awk -F= -v s="$1" '$1 == s { print $2 }'; }
run_on() { # run_on <server> <remote command>; uses whichever way in worked
  local s="$1"; shift
  case "$(how_of "$s")" in
    key) ssh "${SSH_OPTS[@]}" -o IdentitiesOnly=yes -i "$KEY" "$s" "$@" ;;
    new) ssh "${SSH_OPTS[@]}" -o IdentitiesOnly=yes -i "$NEW" "$s" "$@" ;;
    *) ssh "${SSH_OPTS[@]}" "$s" "$@" ;;
  esac
}
for s in "${SERVER_LIST[@]}"; do
  if ssh "${SSH_OPTS[@]}" -o IdentitiesOnly=yes -i "$KEY" "$s" true 2>/dev/null; then how=key
  elif [[ -s "$NEW" ]] && ssh "${SSH_OPTS[@]}" -o IdentitiesOnly=yes -i "$NEW" "$s" true 2>/dev/null; then how=new
  elif ssh "${SSH_OPTS[@]}" "$s" true 2>/dev/null; then how=plain
  else die "can't reach $s with the current key or with plain ssh. Is this computer on the Tailnet? (To leave a server out: SERVERS=\"…\" $0)"; fi
  HOW="$HOW$s=$how
"
  say "$s: reachable ($how)"
done

account="$(aws sts get-caller-identity --query Account --output text 2>/dev/null)" || die "not signed in to AWS (aws sso login)"
[[ "$account" == "$EXPECT_ACCOUNT" ]] || die "signed in to AWS account $account, not Aweborn's ($EXPECT_ACCOUNT)"
say "AWS: account $account"

default_json="$(aws lightsail get-key-pairs --include-default-key-pair --output json)"
default_name="$(jq -r '[.keyPairs[] | select(.name | test("^LightsailDefaultKeyPair"))][0].name // empty' <<<"$default_json")"
default_fp="$(jq -r '[.keyPairs[] | select(.name | test("^LightsailDefaultKeyPair"))][0].fingerprint // empty' <<<"$default_json")"
say "Lightsail default key: ${default_name:-none yet}"

if (( CHECK )); then
  for s in "${SERVER_LIST[@]}"; do
    n="$(run_on "$s" "grep -cF '$OLD_BLOB' ~/.ssh/authorized_keys 2>/dev/null || true")"
    say "$s: the current key is in authorized_keys ${n:-0} time(s)"
  done
  [[ -s "$NEW" ]] && say "a new key from an earlier run is waiting at $NEW"
  echo "Check only: nothing was changed. Run without --check to replace the key."
  exit 0
fi

# ── 2. A new default key in Lightsail ─────────────────────────────────
if [[ -s "$NEW" ]]; then
  say "using the new key an earlier run already fetched ($NEW)"
else
  cur="$(aws lightsail download-default-key-pair --output json)"
  cur_pub="$(as_text "$(jq -r .publicKeyBase64 <<<"$cur")" | awk '{print $1" "$2}')"
  if [[ "${cur_pub#* }" == "$OLD_BLOB" ]]; then
    [[ -n "$default_name" && -n "$default_fp" ]] || die "Lightsail's default key isn't listed, so it can't be deleted. Delete it in the Lightsail console (Account → SSH keys), then run this again."
    aws lightsail delete-key-pair --key-pair-name "$default_name" --expected-fingerprint "$default_fp" >/dev/null
    say "deleted the old default key in Lightsail"
    cur="$(aws lightsail download-default-key-pair --output json)"
    cur_pub="$(as_text "$(jq -r .publicKeyBase64 <<<"$cur")" | awk '{print $1" "$2}')"
    [[ "${cur_pub#* }" != "$OLD_BLOB" ]] || die "Lightsail gave the same key back after the delete. Nothing on the servers was changed."
  else
    say "Lightsail's default key is already a different key from the one in the keys folder: using it"
  fi
  as_text "$(jq -r .privateKeyBase64 <<<"$cur")" > "$NEW"
  chmod 600 "$NEW"
  [[ "$(pub_of "$NEW")" == "$cur_pub" ]] || { rm -f "$NEW"; die "the new private key doesn't match its public key. Nothing on the servers was changed; run this again."; }
  say "new default key saved (not yet in use): $NEW"
fi
NEW_PUB="$(pub_of "$NEW")"
NEW_BLOB="${NEW_PUB#* }"
[[ "$NEW_BLOB" != "$OLD_BLOB" ]] || die "$NEW is the same key as the old one. Delete it and run this again."

# ── 3. The new key onto every server, proven before anything is removed ──
for s in "${SERVER_LIST[@]}"; do
  run_on "$s" "umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; grep -qF '$NEW_BLOB' ~/.ssh/authorized_keys || echo '$NEW_PUB aweborn-admin' >> ~/.ssh/authorized_keys"
  [[ "$(run_on "$s" "grep -cF '$NEW_BLOB' ~/.ssh/authorized_keys")" -ge 1 ]] || die "$s: the new key didn't land in authorized_keys. The old key still works everywhere."
  ssh "${SSH_OPTS[@]}" -o IdentitiesOnly=yes -i "$NEW" "$s" true || die "$s: the new key is in authorized_keys but couldn't log in. The old key still works everywhere."
  say "$s: new key added and logged in"
done

# ── 4. The old key off every server ───────────────────────────────────
for s in "${SERVER_LIST[@]}"; do
  ssh "${SSH_OPTS[@]}" -o IdentitiesOnly=yes -i "$NEW" "$s" \
    "f=~/.ssh/authorized_keys; { grep -vF '$OLD_BLOB' \"\$f\" || true; } > \"\$f.rotating\" && grep -qF '$NEW_BLOB' \"\$f.rotating\" && chmod 600 \"\$f.rotating\" && mv \"\$f.rotating\" \"\$f\""
  left="$(ssh "${SSH_OPTS[@]}" -o IdentitiesOnly=yes -i "$NEW" "$s" "grep -cF '$OLD_BLOB' ~/.ssh/authorized_keys || true")"
  [[ "${left:-0}" == 0 ]] || die "$s: the old key is still in authorized_keys. Run this again."
  say "$s: old key removed"
done

# ── 5. The new key takes the old one's place on this computer ─────────
rm -f "$KEY"
mv "$NEW" "$KEY"
chmod 600 "$KEY"
if [[ -e "$COPY" ]]; then cp "$KEY" "$COPY"; chmod 600 "$COPY"; say "updated the copy at $COPY"; fi
say "the keys folder now holds the new key; the old private key file is deleted"
echo "Done. The old admin key no longer opens any of: ${SERVER_LIST[*]}"
