"""Measurement only (MODEL3D.md, "Kept loaded"): SkinTokens loaded once, then one rig per line of stdin.

  cd $MODEL3D_DIR/SkinTokens && HF_HUB_OFFLINE=1 ../skintokens-venv/bin/python <this file> < commands     each line: <in.glb> <out.glb>

The same call as `demo.py --input … --output … --use_transfer`, with the model and its Blender helper left running. Not used by the worker.
"""
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, os.getcwd())
t = time.time()
import torch  # noqa: E402
import demo  # noqa: E402

imported = round(time.time() - t, 1); t = time.time()
demo.start_bpy_server()
demo.wait_for_bpy_server()
blender = round(time.time() - t, 1); t = time.time()
ckpt = demo.MODEL_CKPTS[0]
demo.load_model(ckpt, None)
mb = lambda n: int(n // (1024 * 1024))
print(json.dumps({"imported": imported, "blender": blender, "loaded": round(time.time() - t, 1), "heldMb": mb(torch.cuda.memory_allocated()), "reservedMb": mb(torch.cuda.memory_reserved())}), flush=True)
for line in sys.stdin:
    parts = line.split()
    if not parts or parts[0] == "quit":
        break
    t = time.time()
    torch.cuda.reset_peak_memory_stats()
    try:
        Path(parts[1]).unlink(missing_ok=True)
        demo.run_rig([Path(parts[0]).resolve()], 5, 0.95, 1.0, 2.0, 10, False, True, False, [Path(parts[1]).resolve()], ckpt, None)
        out = {"wrote": Path(parts[1]).exists()}
    except Exception as err:  # noqa: BLE001
        out = {"error": str(err)[:200]}
    peak = torch.cuda.max_memory_allocated()
    torch.cuda.empty_cache()  # hand its working memory back, so the card only carries the weights between rigs
    out.update(total=round(time.time() - t, 1), peakVramMb=mb(peak), heldMb=mb(torch.cuda.memory_allocated()), reservedMb=mb(torch.cuda.memory_reserved()))
    print(json.dumps(out), flush=True)
