"""Measurement only (MODEL3D.md, "Kept loaded"): TRELLIS loaded once, then one model per line of stdin.

  trellis-venv/bin/python bench_shape.py < commands     each line: <picture.png> <out.glb> <seed>

Prints one JSON line when loaded and one per model: seconds per stage, what PyTorch holds between models
(`heldMb`), what it reserved (`reservedMb`) and the most it held while making (`peakVramMb`). Not used by the worker.
"""
import argparse
import gc
import json
import sys
import time

import torch

import shape

t = time.time()
pipe = shape.load_pipeline()
mb = lambda n: int(n // (1024 * 1024))
print(json.dumps({"loaded": round(time.time() - t, 1), "heldMb": mb(torch.cuda.memory_allocated()), "reservedMb": mb(torch.cuda.memory_reserved())}), flush=True)
for line in sys.stdin:
    parts = line.split()
    if not parts or parts[0] == "quit":
        break
    gc.collect(); torch.cuda.empty_cache()  # TRELLIS's results hold each other in cycles: without this each model leaves 2 GB behind
    t = time.time()
    try:
        stats = shape.make(pipe, argparse.Namespace(image=parts[0], out=parts[1], seed=int(parts[2]), faces=40000, texture=1024))
        stats.update(total=round(time.time() - t, 1), heldMb=mb(torch.cuda.memory_allocated()), reservedMb=mb(torch.cuda.memory_reserved()))
        stats.pop("facing", None)
    except (Exception, SystemExit) as err:  # noqa: BLE001  out of memory lands here; the line says so and the next model is still tried
        stats = {"error": str(err)[:200], "total": round(time.time() - t, 1)}
    gc.collect(); torch.cuda.empty_cache()
    stats.update(heldMb=mb(torch.cuda.memory_allocated()), reservedMb=mb(torch.cuda.memory_reserved()))
    print(json.dumps(stats), flush=True)
