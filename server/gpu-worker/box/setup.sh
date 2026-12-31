#!/usr/bin/env bash
# First-boot setup of the GPU box. The stack's UserData (infra/cloudformation-gpu.yml)
# joins the Tailnet, clones this repository and calls this script as root.
#
# First run 2026-12-28 on the first box: it ran through to the test pictures
# (boot to first picture about 8 minutes). It logs to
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
apt-get install -y git curl ca-certificates jq python3-venv python3-pip cmake build-essential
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
echo "ComfyUI at $(sudo -u aweborn git -C "$COMFY" describe --tags --always)"

# 4. The weights, each checked against the hash in models.json.
sudo -u aweborn -H env WEIGHTS_BUCKET="${WEIGHTS_BUCKET:-}" MODELS_DIR="$COMFY/models" bash "$WORKER/box/fetch-weights.sh"

# 4b. The judge: the vision model that checks every 18+ picture (src/adult.ts).
#     llama.cpp (MIT) built here for the card, at a fixed tag; its weights came with step 4.
#     First built on the box 2026-12-29 (16 minutes on 8 cores, almost all of it the CUDA part).
JUDGE=/opt/judge
LLAMA_REF="${LLAMA_REF:-b13808}"
JUDGE_MODELS="$COMFY/models/judge"
mkdir -p "$JUDGE"; chown aweborn:aweborn "$JUDGE"
if [[ ! -x "$JUDGE/llama.cpp/build/bin/llama-server" ]]; then
  sudo -u aweborn -H bash -euo pipefail <<LLAMA
[[ -d "$JUDGE/llama.cpp/.git" ]] || git clone --depth 1 --branch "$LLAMA_REF" https://github.com/ggml-org/llama.cpp "$JUDGE/llama.cpp"
cd "$JUDGE/llama.cpp"
export PATH=/usr/local/cuda/bin:\$PATH
cmake -B build -DGGML_CUDA=ON -DLLAMA_CURL=OFF -DCMAKE_BUILD_TYPE=Release
cmake --build build --target llama-server -j "\$(nproc)"
LLAMA
fi

# 4c. 3D models: TRELLIS and SkinTokens, each in its own Python (MODEL3D.md). A failure here does not
#     stop the box from making pictures. Installed, the recipe is still off: the worker refuses it
#     until MODEL3D_DIR is in its settings, which happens here only when the stack says MODEL3D_ON=1.
MODEL3D_DIR_LINE=""
if WEIGHTS_BUCKET="${WEIGHTS_BUCKET:-}" bash "$WORKER/box/setup-model3d.sh"; then
  [[ "${MODEL3D_ON:-0}" == 1 ]] && MODEL3D_DIR_LINE="MODEL3D_DIR=/opt/model3d"
else
  echo "!!! the 3D install failed; pictures are not affected"
fi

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
  echo "JUDGE_URL=http://127.0.0.1:8189"
  echo "JUDGE_MODEL=judge"
  [[ -z "$MODEL3D_DIR_LINE" ]] || echo "$MODEL3D_DIR_LINE"
} > "$ENV_FILE.new"
install -m 600 -o root -g root "$ENV_FILE.new" "$ENV_FILE"; rm -f "$ENV_FILE.new"

# The month's awake count (src/meter.ts) lives here, across sleeps.
install -d -m 750 -o aweborn -g aweborn /var/lib/aweborn-gpu

# The one thing the worker's user may do as root: put the box to sleep.
echo 'aweborn ALL=(root) NOPASSWD: /sbin/shutdown -h now' > /etc/sudoers.d/aweborn-gpu-sleep
chmod 440 /etc/sudoers.d/aweborn-gpu-sleep
visudo -cf /etc/sudoers.d/aweborn-gpu-sleep
# The judge runs only around 18+ jobs: the worker starts it for one and stops it before the next ordinary job.
echo 'aweborn ALL=(root) NOPASSWD: /usr/bin/systemctl stop aweborn-judge.service, /usr/bin/systemctl start aweborn-judge.service' > /etc/sudoers.d/aweborn-gpu-judge
chmod 440 /etc/sudoers.d/aweborn-gpu-judge
visudo -cf /etc/sudoers.d/aweborn-gpu-judge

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

# The judge sits on the card beside ComfyUI (7.2 GB of 23). ComfyUI takes the whole card when the
# judge is not on it, so the judge asks ComfyUI to let go before it loads (seen 2026-12-29: without
# this a restarted judge could not load, and every 18+ job was refused until ComfyUI was cleared).
# --cache-ram 0: llama-server otherwise keeps up to 8 GB of old requests in memory, and with ComfyUI
# holding 22 GB of the machine's 32 the kernel killed ComfyUI twice that evening.
cat > /etc/systemd/system/aweborn-judge.service <<UNIT
[Unit]
Description=The judge: a vision model that checks every 18+ picture (127.0.0.1 only)
After=network-online.target

[Service]
User=aweborn
ExecStartPre=-/usr/bin/curl -s -m 20 -o /dev/null -X POST -H "Content-Type: application/json" -d '{"unload_models":true,"free_memory":true}' http://127.0.0.1:8188/free
ExecStartPre=/bin/sleep 3
ExecStart=$JUDGE/llama.cpp/build/bin/llama-server --host 127.0.0.1 --port 8189 --alias judge -m $JUDGE_MODELS/Qwen3VL-8B-Instruct-Q4_K_M.gguf --mmproj $JUDGE_MODELS/mmproj-Qwen3VL-8B-Instruct-F16.gguf -ngl 99 -c 4096 --parallel 1 --cache-ram 0 --no-webui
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

# Ubuntu's automatic updates (apt-daily-upgrade) end with `needrestart`, which restarts services whose
# libraries changed. That restarted ComfyUI in the middle of a job (2026-12-30 6:02 PM ET, after a
# libsqlite3 upgrade; confirmed from the box's update log). Our three services are left alone:
# the box stops when idle, so they start fresh on the new libraries at the next wake anyway.
mkdir -p /etc/needrestart/conf.d
cat > /etc/needrestart/conf.d/aweborn.conf <<'NR'
$nrconf{override_rc}{qr(^aweborn-)} = 0;
NR

systemctl daemon-reload
# The judge is not started at boot (the worker starts it for an 18+ job); it is started once here so the
# smoke test below can prove it loads.
systemctl disable aweborn-judge.service 2>/dev/null || true
systemctl enable --now aweborn-comfy.service aweborn-gpu-worker.service
systemctl start aweborn-judge.service

# 6. Proof: one real picture through the worker, from this box.
bash "$WORKER/box/smoke.sh"
echo "=== GPU box setup complete at $(date) ==="
