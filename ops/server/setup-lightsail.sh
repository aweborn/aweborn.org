#!/usr/bin/env bash
# Aweborn operations server on Lightsail: what the instance runs at first boot.
# Called as root by the UserData in infra/cloudformation-ops.yml, after the box
# has joined the Tailnet and cloned this repository. Safe to run again.
#
# It installs the programs and an EMPTY Paperclip. It holds no secret and asks
# for none: the company, its secrets and the Drive and calendar sign-ins arrive
# from the old machine with ops/server/move-to-aws.sh.
#
# Replaces history/bootstrap.ps1 and history/setup-wsl.sh, which were for the home server.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }

PAPERCLIP_VERSION=2026.1214.0     # the pin. Change it on purpose (ops/server/README.md -> Day to day)
OPS_USER=aweborn
REPO=/srv/aweborn/aweborn.org
say() { printf '\n== %s\n' "$*"; }
export DEBIAN_FRONTEND=noninteractive

say "0/6 swap (headroom for installs and for agent runs on 4 GB)"
if ! swapon --show | grep -q /swapfile; then
  [[ -f /swapfile ]] || { fallocate -l 4G /swapfile; chmod 600 /swapfile; mkswap /swapfile; }
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
free -m | head -3

say "1/6 packages"
apt-get install -y git curl ca-certificates jq rclone fuse3 gh
timedatectl set-timezone America/New_York   # timers and logs read in Alex's time

say "2/6 Node.js 24 (Paperclip needs 24.11 or newer)"
if ! node --version 2>/dev/null | grep -q '^v24\.'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node --version

say "3/6 Claude Code (the program each agent runs as)"
command -v claude >/dev/null || npm install -g @anthropic-ai/claude-code
claude --version || true

say "4/6 the agents' user, its folders and its systemd session"
id "$OPS_USER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$OPS_USER"
mkdir -p /srv/aweborn/drive /srv/aweborn/ops-write
chown "$OPS_USER:$OPS_USER" /srv/aweborn /srv/aweborn/drive /srv/aweborn/ops-write
loginctl enable-linger "$OPS_USER"          # its services run with nobody signed in
OPS_UID="$(id -u "$OPS_USER")"
systemctl start "user@$OPS_UID.service"
# Run a command as the agents' user with its systemd session reachable.
# umask 022: Ubuntu gives a new user 002 (group-writable files), and Paperclip's
# installer then refuses its own bundled binary with "Copilot executable has
# unsafe permissions", exiting 1 with no message under npx (first boot, 2026-12-21).
as_ops() { sudo -u "$OPS_USER" -H env XDG_RUNTIME_DIR="/run/user/$OPS_UID" PATH="/home/$OPS_USER/.local/bin:/usr/bin:/bin" bash -lc "umask 022; $*" < /dev/null; }   # no terminal: a prompt fails at once instead of waiting forever

say "5/6 Paperclip $PAPERCLIP_VERSION, bound to the Tailnet address only, sign-in on"
if ! as_ops 'command -v paperclipai' >/dev/null 2>&1; then
  as_ops "npx --yes --registry https://registry.npmjs.org paperclipai@$PAPERCLIP_VERSION install --version $PAPERCLIP_VERSION --yes"
fi
as_ops 'paperclipai --version'
if [[ ! -d "/home/$OPS_USER/.paperclip/instances" ]]; then
  as_ops 'paperclipai onboard --yes --bind tailnet --install-service'
fi
SELF="$(tailscale status --json | jq -r '.Self.HostName')"
FQDN="$(tailscale status --json | jq -r '.Self.DNSName' | sed 's/\.$//')"
for h in "$SELF" "$FQDN" aweborn-ops "${FQDN/#$SELF/aweborn-ops}"; do
  as_ops "paperclipai allowed-hostname '$h'" || true
done

say "6/6 units from the repository (installed, NOT started: they need the sign-ins that arrive with the move)"
UNITS="/home/$OPS_USER/.config/systemd/user"
as_ops "mkdir -p '$UNITS/paperclipai.service.d'"
as_ops "cp $REPO/ops/server/aweborn-drive.service $REPO/ops/server/aweborn-ops-write.service $REPO/ops/server/aweborn-backup.service $REPO/ops/server/aweborn-backup.timer '$UNITS/'"
as_ops "cp $REPO/ops/server/paperclipai-env.conf '$UNITS/paperclipai.service.d/'"
as_ops 'systemctl --user daemon-reload'
as_ops 'paperclipai service restart' || true     # picks up the telemetry-off drop-in
as_ops 'paperclipai service status' || true

echo
echo "Done. Empty Paperclip at http://$SELF:3100 (Tailnet only)."
echo "Next: ops/server/move-to-aws.sh, run on the old machine."
