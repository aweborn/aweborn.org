#!/usr/bin/env bash
# First-boot setup of the GPU box. The stack's UserData (infra/cloudformation-gpu.yml)
# joins the Tailnet, clones this repository and calls this script as root.
#
# NOT YET RUN on a real box (2026-12-27): the account's GPU limit was 0 when
# this was written (granted 2026-12-24; the box is not created). Expect to fix things here on the first create. It logs to
# /var/log/aweborn-gpu-setup.log and ends with a real picture or a clear failure.
#
#   WEIGHTS_BUCKET   Aweborn's own copy of the weights (from the stack)
#   COMFY_REF        ComfyUI tag or commit to run (from the stack)
#   IDLE_MINUTES     quiet minutes before the box sleeps (from the stack)
#   /etc/aweborn-gpu-worker.env must already hold WORKER_TOKEN (UserData writes it)
set -euo pipefail
exec > >(tee -a /var/log/aweborn-gpu-setup.log) 2>&1
echo "=== GPU box setup starting at $(date) ==="

REPO=/srv/aweborn/aweborn.org
WORKER="$REPO/server/gpu-worker"
COMFY=/opt/comfy/ComfyUI
VENV=/opt/comfy/venv
ENV_FILE=/etc/aweborn-gpu-worker.env
COMFY_REF="${COMFY_REF:-master}"
export DEBIAN_FRONTEND=noninteractive

grep -q '^WORKER_TOKEN=.\{24,\}' "$ENV_FILE" || { echo "!!! $ENV_FILE has no WORKER_TOKEN of 24+ characters"; exit 1; }

# 1. The card. The Deep Learning base image ships the NVIDIA driver; a plain Ubuntu image gets it here.
if ! nvidia-smi >/dev/null 2>&1; then
  echo "No NVIDIA driver yet: installing the one Ubuntu recommends for this card"
  apt-get update -y
  apt-get install -y ubuntu-drivers-common
  ubuntu-drivers install --gpgpu
  modprobe nvidia || true
fi
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader \
  || { echo "!!! nvidia-smi still fails: the driver needs a reboot or this image has no driver for the card"; exit 1; }

# 2. Tools.
apt-get update -y
apt-get install -y git curl ca-certificates jq python3-venv python3-pip
if ! command -v node >/dev/null || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
command -v aws >/dev/null || { apt-get install -y unzip; curl -fsSL https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip -o /tmp/awscli.zip; unzip -q /tmp/awscli.zip -d /tmp; /tmp/aws/install; }

# 3. ComfyUI, in its own folder and its own Python, as the unprivileged user.
#    GPL-3.0: it runs as its own process and the worker only speaks HTTP to it.
mkdir -p /opt/comfy
chown -R aweborn:aweborn /opt/comfy
sudo -u aweborn -H bash -euo pipefail <<COMFY
[[ -d "$COMFY/.git" ]] || git clone https://github.com/comfyanonymous/ComfyUI "$COMFY"
git -C "$COMFY" fetch --tags origin
git -C "$COMFY" checkout --detach "$COMFY_REF" 2>/dev/null || git -C "$COMFY" checkout --detach "origin/$COMFY_REF"
[[ -x "$VENV/bin/python" ]] || python3 -m venv "$VENV"
"$VENV/bin/pip" install --upgrade pip
"$VENV/bin/pip" install -r "$COMFY/requirements.txt"
COMFY
echo "ComfyUI at $(git -C "$COMFY" describe --tags --always)"

# 4. The weights, each checked against the hash in models.json.
sudo -u aweborn -H env WEIGHTS_BUCKET="${WEIGHTS_BUCKET:-}" MODELS_DIR="$COMFY/models" bash "$WORKER/box/fetch-weights.sh"

# 5. The worker.
sudo -u aweborn -H bash -c "cd '$WORKER' && npm ci --omit=dev"
{
  grep '^WORKER_TOKEN=' "$ENV_FILE"
  echo "PORT=8190"
  echo "COMFY_URL=http://127.0.0.1:8188"
  echo "COMFY_OUTPUT_DIR=$COMFY/output"
  echo "IDLE_MINUTES=${IDLE_MINUTES:-15}"
  echo "SLEEP_WHEN_IDLE=1"
  echo "AWAKE_STATE_FILE=/var/lib/aweborn-gpu/awake.json"
} > "$ENV_FILE.new"
install -m 600 -o root -g root "$ENV_FILE.new" "$ENV_FILE"; rm -f "$ENV_FILE.new"

# The month's awake count (src/meter.ts) lives here, across sleeps.
install -d -m 750 -o aweborn -g aweborn /var/lib/aweborn-gpu

# The one thing the worker's user may do as root: put the box to sleep.
echo 'aweborn ALL=(root) NOPASSWD: /sbin/shutdown -h now' > /etc/sudoers.d/aweborn-gpu-sleep
chmod 440 /etc/sudoers.d/aweborn-gpu-sleep
visudo -cf /etc/sudoers.d/aweborn-gpu-sleep

cat > /etc/systemd/system/aweborn-comfy.service <<UNIT
[Unit]
Description=ComfyUI for the Aweborn GPU worker (127.0.0.1 only)
After=network-online.target
Wants=network-online.target

[Service]
User=aweborn
WorkingDirectory=$COMFY
ExecStart=$VENV/bin/python main.py --listen 127.0.0.1 --port 8188
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

cat > /etc/systemd/system/aweborn-gpu-worker.service <<UNIT
[Unit]
Description=Aweborn GPU worker (jobs in, files out, sleeps when quiet)
After=aweborn-comfy.service tailscaled.service
Wants=aweborn-comfy.service

[Service]
User=aweborn
WorkingDirectory=$WORKER
EnvironmentFile=$ENV_FILE
# Each wake runs what main says: recipes and the worker are files in this repository.
ExecStartPre=-/usr/bin/git -C $REPO pull --ff-only
ExecStartPre=-/usr/bin/npm install --omit=dev --prefer-offline --no-audit --no-fund
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now aweborn-comfy.service aweborn-gpu-worker.service

# 6. Proof: one real picture through the worker, from this box.
bash "$WORKER/box/smoke.sh"
echo "=== GPU box setup complete at $(date) ==="
