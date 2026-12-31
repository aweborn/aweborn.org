"""Measurement only (MODEL3D.md, "Kept loaded"): TRELLIS loaded once, then one model per line of stdin.

  trellis-venv/bin/python bench_shape.py < commands     each line: <picture.png> <out.glb> <seed>

Prints one JSON line when loaded and one per model: seconds per stage, what PyTorch holds between models
(`heldMb`), what it reserved (`reservedMb`) and the most it held while making (`peakVramMb`). Not used by the worker.
"""
import argparse
import gc
import json
import os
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
    if os.environ.get("BENCH_DEBUG"):  # what is still on the card, largest first, and what kind of thing holds it
        held = {}
        for o in gc.get_objects():
            try:
                if torch.is_tensor(o) and o.is_cuda:
                    held.setdefault((tuple(o.shape), str(o.dtype)), []).append(o)
            except Exception:  # noqa: BLE001
                pass
        top = sorted(held.items(), key=lambda kv: -sum(t.numel() * t.element_size() for t in kv[1]))[:6]
        for (shp, dt), ts in top:
            refs = [type(r).__name__ + (":" + ",".join(k for k, v in r.items() if v is ts[0])[:60] if isinstance(r, dict) else "") for r in gc.get_referrers(ts[0])][:4]
            print(f"DEBUG {len(ts)}x {shp} {dt} {mb(sum(t.numel() * t.element_size() for t in ts))}MB held by {refs}", file=sys.stderr, flush=True)
        if top:  # follow the largest one upward: who holds the thing that holds it
            seen, cur = {id(held), id(top)}, top[0][1][-1]
            for depth in range(6):
                nxt = None
                for r in gc.get_referrers(cur):
                    if id(r) in seen or r is top[0][1] or type(r).__name__ == "frame":
                        continue
                    seen.add(id(r))
                    what = type(r).__name__
                    if isinstance(r, dict):
                        what += ":" + ",".join(str(k) for k, v in r.items() if v is cur)[:80] + " in " + str(r.get("__name__", r.get("__qualname__", "")))[:60]
                    elif hasattr(r, "__qualname__"):
                        what += ":" + r.__qualname__
                    elif hasattr(r, "__class__") and what not in ("list", "tuple", "cell"):
                        what += ":" + type(r).__module__
                    print(f"DEBUG up{depth} {what}", file=sys.stderr, flush=True)
                    nxt = nxt or r
                if nxt is None:
                    break
                cur = nxt
        del held, top
    print(json.dumps(stats), flush=True)
