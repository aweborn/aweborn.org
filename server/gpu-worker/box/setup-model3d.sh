#!/usr/bin/env bash
# Installs what the `model3d` recipe needs on the GPU box: TRELLIS (picture to
# textured mesh) and SkinTokens (skeleton and skin weights), each in its own
# Python, under /opt/model3d. Run as root; safe to run again. box/setup.sh calls
# it, and it can be run by hand on a box that is already set up.
#
# First run 2026-12-30 on the A10G box. What it installs and why these:
# ../MODEL3D.md. Nothing here is compiled against the CUDA toolkit: every
# package is a wheel, and the two non-commercial pieces TRELLIS ships with
# (nvdiffrast, diff-gaussian-rasterization) are not installed at all;
# model3d/shape.py bakes the texture without them.
#
#   WEIGHTS_BUCKET   Aweborn's own copy of the weights (from the stack)
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT=/opt/model3d
MODELS=/opt/comfy/ComfyUI/models/model3d
TRELLIS_REF=193e0502b5cb3eb5997ec457d5340e95d09b158e      # microsoft/TRELLIS main, read 2026-12-29 (MIT)
SKINTOKENS_REF=273b691d35989d71cd17ff2895fdc735097b92d1   # VAST-AI-Research/SkinTokens main, read 2026-12-29 (MIT)
DINOV2_REF=7764ea0f912e53c92e82eb78a2a1631e92725fc8       # facebookresearch/dinov2 (Apache-2.0)
QWEN_CONFIG_REF=main                                      # Qwen/Qwen3-0.6B: config and tokenizer only, no weights (Apache-2.0)

install -d -o aweborn -g aweborn "$ROOT" "$MODELS"

# Blender's Python module (SkinTokens reads and writes meshes with it) wants these, even with no screen.
DEBIAN_FRONTEND=noninteractive apt-get install -y libxfixes3 libxi6 libxxf86vm1 libxkbcommon0 libsm6 libice6 libgl1 libxrender1 libegl1 libxext6

sudo -u aweborn -H env ROOT="$ROOT" TRELLIS_REF="$TRELLIS_REF" SKINTOKENS_REF="$SKINTOKENS_REF" DINOV2_REF="$DINOV2_REF" QWEN_CONFIG_REF="$QWEN_CONFIG_REF" bash -euo pipefail <<'AS_AWEBORN'
cd "$ROOT"
[[ -x tools/bin/uv ]] || { python3 -m venv tools; tools/bin/pip install -q --upgrade pip uv; }
UV="$ROOT/tools/bin/uv"
export UV_PYTHON_INSTALL_DIR="$ROOT/python" UV_CACHE_DIR="$ROOT/.uv-cache" UV_LINK_MODE=copy

checkout() { # url dir ref
  [[ -d "$2/.git" ]] || git clone -q "$1" "$2"
  git -C "$2" fetch -q origin
  git -C "$2" checkout -q --detach "$3"
  git -C "$2" submodule update -q --init --recursive
}
checkout https://github.com/microsoft/TRELLIS TRELLIS "$TRELLIS_REF"
checkout https://github.com/VAST-AI-Research/SkinTokens SkinTokens "$SKINTOKENS_REF"
checkout https://github.com/facebookresearch/dinov2 dinov2 "$DINOV2_REF"

# TRELLIS: its own README's versions (torch 2.4.0, CUDA 12.1 runtime inside the wheels).
if [[ ! -f trellis-venv/.done ]]; then
  "$UV" venv -q --python 3.11 trellis-venv
  "$UV" pip install -q --python trellis-venv/bin/python torch==2.4.0 torchvision==0.19.0 xformers==0.0.27.post2 --index-url https://download.pytorch.org/whl/cu121
  "$UV" pip install -q --python trellis-venv/bin/python 'numpy<2' setuptools pillow imageio tqdm easydict opencv-python-headless scipy \
    rembg onnxruntime trimesh xatlas fast-simplification 'transformers==4.46.3' safetensors huggingface_hub spconv-cu120
  # utils3d (MIT) at the commit TRELLIS's own setup.sh names.
  "$UV" pip install -q --python trellis-venv/bin/python git+https://github.com/EasternJournalist/utils3d.git@9a4eb15e4021b67b12c460c7057d642626897ec8
  touch trellis-venv/.done
fi

# SkinTokens: its own README's versions (torch 2.7.0, CUDA 12.8 runtime inside the wheels).
if [[ ! -f skintokens-venv/.done ]]; then
  "$UV" venv -q --python 3.11 skintokens-venv
  "$UV" pip install -q --python skintokens-venv/bin/python torch==2.7.0 torchvision==0.22.0 --index-url https://download.pytorch.org/whl/cu128
  "$UV" pip install -q --python skintokens-venv/bin/python -r SkinTokens/requirements.txt
  # Two things its requirements.txt leaves out or leaves open (found on the first run, 2026-12-30):
  # it imports scipy, and it imports a name that diffusers removed after 0.35.
  "$UV" pip install -q --python skintokens-venv/bin/python scipy 'diffusers==0.35.2'
  # flash-attn: the project's own prebuilt wheel for this torch and Python, so nothing is compiled here.
  "$UV" pip install -q --python skintokens-venv/bin/python \
    https://github.com/Dao-AILab/flash-attention/releases/download/v2.8.3/flash_attn-2.8.3+cu12torch2.7cxx11abiTRUE-cp311-cp311-linux_x86_64.whl
  touch skintokens-venv/.done
fi

# SkinTokens reads the shape of its language-model backbone from Qwen3-0.6B's config (no weights).
if [[ ! -f SkinTokens/models/Qwen3-0.6B/config.json ]]; then
  skintokens-venv/bin/python - <<PY
from huggingface_hub import snapshot_download
snapshot_download(repo_id="Qwen/Qwen3-0.6B", revision="$QWEN_CONFIG_REF", local_dir="$ROOT/SkinTokens/models/Qwen3-0.6B", ignore_patterns=["*.bin", "*.safetensors"])
PY
fi
rm -rf "$ROOT/.uv-cache"   # ten GB of downloaded wheels, already unpacked into the two Pythons
AS_AWEBORN

# The weights, by hash (models.json), from our bucket where we have them.
sudo -u aweborn -H env WEIGHTS_BUCKET="${WEIGHTS_BUCKET:-}" MODELS_DIR=/opt/comfy/ComfyUI/models ONLY_DIR=model3d bash "$HERE/fetch-weights.sh"

# TRELLIS reads which weights to load from a pipeline.json beside them: ours (model3d/trellis/pipeline.json).
install -o aweborn -g aweborn -m 644 "$HERE/../model3d/trellis/pipeline.json" "$MODELS/trellis/pipeline.json"

# SkinTokens looks for its checkpoints under its own folder.
sudo -u aweborn -H bash -euo pipefail <<LINKS
mkdir -p $ROOT/SkinTokens/experiments/articulation_xl_quantization_256_token_4 $ROOT/SkinTokens/experiments/skin_vae_2_10_32768
ln -sfn $MODELS/skintokens/grpo_1400.ckpt $ROOT/SkinTokens/experiments/articulation_xl_quantization_256_token_4/grpo_1400.ckpt
ln -sfn $MODELS/skintokens/last.ckpt $ROOT/SkinTokens/experiments/skin_vae_2_10_32768/last.ckpt
LINKS

# The card is shared with the judge (7 GB). A 3D job needs it, so the worker's user may stop the
# judge for the length of a job and start it again after: these two commands and no others.
cat > /etc/sudoers.d/aweborn-gpu-model3d <<'SUDO'
aweborn ALL=(root) NOPASSWD: /usr/bin/systemctl stop aweborn-judge.service, /usr/bin/systemctl start aweborn-judge.service
SUDO
chmod 440 /etc/sudoers.d/aweborn-gpu-model3d
visudo -cf /etc/sudoers.d/aweborn-gpu-model3d

echo "model3d: installed under $ROOT. The recipe stays off until MODEL3D_DIR=$ROOT is in /etc/aweborn-gpu-worker.env."
