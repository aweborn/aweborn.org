#!/usr/bin/env bash
# Aweborn operations server: Ubuntu (WSL2) side.
# Written 2026-12-18 from Paperclip's docs; not yet run on the server.
#
# First time, get this repository onto the machine:
#   sudo mkdir -p /srv/aweborn && sudo chown "$USER" /srv/aweborn
#   sudo apt-get update && sudo apt-get install -y git
#   git clone https://github.com/aweborn/aweborn.org /srv/aweborn/aweborn.org
#   bash /srv/aweborn/aweborn.org/ops/server/history/setup-wsl.sh   (history: the home server is retired)
#
# Safe to run again: each step checks whether it is already done.
# It never asks for, reads or stores a password or key. Where a person has to
# sign in, it stops and says so.
set -euo pipefail

REPO=/srv/aweborn/aweborn.org
NODE_NAME=aweborn-ops
say() { printf '\n== %s\n' "$*"; }
pause_for_alex() { printf '\n>> ALEX: %s\n   Press Enter when done. ' "$*"; read -r _; }

say "1/6 systemd"
# Paperclip's background service and tailscaled both need systemd.
if [ "$(ps -p 1 -o comm=)" != "systemd" ]; then
  printf '[boot]\nsystemd=true\n' | sudo tee /etc/wsl.conf >/dev/null
  echo "systemd was off. It is now set in /etc/wsl.conf."
  echo "In PowerShell run:  wsl --shutdown   then open Ubuntu and run this script again."
  exit 1
fi

say "2/6 base packages"
sudo apt-get update -y
sudo apt-get install -y git curl ca-certificates

say "3/6 Tailscale (this Ubuntu becomes its own Tailnet device: $NODE_NAME)"
if ! command -v tailscale >/dev/null; then
  curl -fsSL https://tailscale.com/install.sh | sh
fi
sudo systemctl enable --now tailscaled
if ! tailscale status >/dev/null 2>&1; then
  echo "Starting sign-in. A link is printed below."
  sudo tailscale up --hostname="$NODE_NAME" || true
  pause_for_alex "open the link above, sign in to Tailscale and approve the device '$NODE_NAME'."
fi
tailscale ip -4

say "4/6 Paperclip"
if ! command -v paperclipai >/dev/null; then
  tmp=$(mktemp -d); cd "$tmp"
  # Download first, check the published checksum, then run: the installer
  # prints and confirms anything that needs sudo (it installs Node.js 24).
  curl -fsSLO https://paperclip.ing/install.sh
  curl -fsSLO https://paperclip.ing/install.sh.sha256
  sha256sum -c install.sh.sha256
  bash install.sh --no-onboard
  cd - >/dev/null
  export PATH="$HOME/.local/bin:$PATH"
fi
if [ ! -d "$HOME/.paperclip/instances" ]; then
  # --bind tailnet: listen only on this machine's Tailscale address, with sign-in on.
  paperclipai onboard --yes --bind tailnet --install-service
fi
paperclipai allowed-hostname "$NODE_NAME" || true
paperclipai doctor || true
paperclipai service status || true

say "5/6 Claude Code (the program each agent runs as)"
if ! command -v claude >/dev/null; then
  curl -fsSL https://claude.ai/install.sh | bash
  export PATH="$HOME/.local/bin:$PATH"
fi
pause_for_alex "in another Ubuntu window run 'claude' once and sign in (or skip this and give the agents an API key in Paperclip's secrets page later)."

say "6/6 Repository"
if [ ! -d "$REPO/.git" ]; then
  sudo mkdir -p /srv/aweborn && sudo chown "$USER" /srv/aweborn
  git clone https://github.com/aweborn/aweborn.org "$REPO"
else
  git -C "$REPO" pull --ff-only
fi

cat <<MSG

Done on this side. What is left needs Alex (ops/server/README.md, steps 3 to 6):
  1. Open  http://$NODE_NAME:3100  from any Tailnet device and create the board account.
  2. Here:  paperclipai auth login      and approve it in the browser.
  3. Here:  paperclipai company import $REPO/ops/company --target new --new-company-name "Aweborn"
  4. In the dashboard: check budgets, test the chief of staff, turn on its heartbeat only.
MSG
