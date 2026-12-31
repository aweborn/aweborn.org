"""
A reference picture in, a textured GLB out, with TRELLIS-image-large (Microsoft, MIT).

    /opt/model3d/trellis-venv/bin/python shape.py --image in.png --out out.glb --seed 1 --stats stats.json

The worker runs this once per job as its own process, so the card is empty
again when it ends (src/model3d.ts).

Why this is not TRELLIS's own export. TRELLIS's `to_glb` paints the mesh by
rendering its coloured points from a hundred sides (diff-gaussian-rasterization:
Inria's licence, research use only) and fitting a texture to those renders
(nvdiffrast: NVIDIA's licence, research and evaluation only). Neither is
installed. Here the texture is painted straight from the model's own coloured
points: every texel takes the colour of the points nearest to its place on the
surface. Slightly softer than the fitted texture, no renderer needed, and every
piece that runs is MIT, Apache-2.0 or BSD.

Environment: TRELLIS_DIR, DINOV2_DIR (the pinned checkouts), MODEL3D_MODELS (the
folder models.json fills: trellis/, dinov2/, u2net/).
"""
import argparse
import json
import os
import sys
import time

ROOT = os.environ.get("MODEL3D_DIR", "/opt/model3d")
TRELLIS_DIR = os.environ.get("TRELLIS_DIR", f"{ROOT}/TRELLIS")
DINOV2_DIR = os.environ.get("DINOV2_DIR", f"{ROOT}/dinov2")
MODELS = os.environ.get("MODEL3D_MODELS", "/opt/comfy/ComfyUI/models/model3d")

os.environ.setdefault("ATTN_BACKEND", "xformers")
os.environ.setdefault("SPCONV_ALGO", "native")  # "auto" spends the first run benchmarking
os.environ.setdefault("U2NET_HOME", f"{MODELS}/u2net")
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
os.environ.setdefault("HF_HUB_OFFLINE", "1")  # everything is on the disk, by hash; nothing is fetched at run time
sys.path.insert(0, TRELLIS_DIR)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # facing.py, beside this file
# TRELLIS's package imports three things this script never needs: open3d (its text-to-3D pipeline;
# large), plyfile (saving points to a .ply; GPL-3.0) and kaolin (FlexiCubes takes one helper from it
# that only checks a tensor's shape). Stand-ins let the import pass without them.
from unittest.mock import MagicMock  # noqa: E402
for _unused in ("open3d", "plyfile", "kaolin", "kaolin.utils", "kaolin.utils.testing"):
    sys.modules.setdefault(_unused, MagicMock())

import numpy as np  # noqa: E402
import torch  # noqa: E402
from PIL import Image  # noqa: E402

C0 = 0.28209479177387814  # the constant term of spherical harmonics: how the points store colour


def load_pipeline():
    # TRELLIS asks torch.hub for DINOv2 by name, which would fetch code and weights from the
    # network at run time. Hand it our pinned checkout and our hashed weight file instead.
    hub_load = torch.hub.load

    def local_hub(repo, name, *a, **kw):
        if repo == "facebookresearch/dinov2":
            model = hub_load(DINOV2_DIR, name, source="local", pretrained=False)
            model.load_state_dict(torch.load(f"{MODELS}/dinov2/{name}4_pretrain.pth", map_location="cpu", weights_only=True))
            return model
        return hub_load(repo, name, *a, **kw)

    torch.hub.load = local_hub
    from trellis.pipelines import TrellisImageTo3DPipeline
    pipe = TrellisImageTo3DPipeline.from_pretrained(f"{MODELS}/trellis")
    pipe.cuda()
    return pipe


def keep_large_pieces(vertices, faces, least=0.02):
    """Drops specks: pieces of the mesh with under 2% of the faces of the largest piece."""
    import trimesh
    mesh = trimesh.Trimesh(vertices, faces, process=False)
    parts = trimesh.graph.connected_components(mesh.face_adjacency, nodes=np.arange(len(faces)), min_len=1)
    if len(parts) <= 1:
        return vertices, faces
    biggest = max(len(p) for p in parts)
    keep = np.concatenate([p for p in parts if len(p) >= biggest * least])
    mesh.update_faces(np.isin(np.arange(len(faces)), keep))
    mesh.remove_unreferenced_vertices()
    return np.asarray(mesh.vertices), np.asarray(mesh.faces)


def texel_positions(vertices, faces, uvs, size):
    """For every texel inside a triangle's patch of the texture: where on the surface it lies."""
    pos = np.zeros((size, size, 3), np.float32)
    mask = np.zeros((size, size), bool)
    # Texel centres: column c is u = (c + 0.5) / size; row r is v = 1 - (r + 0.5) / size (v = 1 is the top row).
    px = uvs[:, 0] * size - 0.5
    py = (1.0 - uvs[:, 1]) * size - 0.5
    for f in faces:
        x, y = px[f], py[f]
        x0, x1 = max(int(np.floor(x.min())), 0), min(int(np.ceil(x.max())), size - 1)
        y0, y1 = max(int(np.floor(y.min())), 0), min(int(np.ceil(y.max())), size - 1)
        if x1 < x0 or y1 < y0:
            continue
        d = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
        if abs(d) < 1e-12:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        a = ((y[1] - y[2]) * (gx - x[2]) + (x[2] - x[1]) * (gy - y[2])) / d
        b = ((y[2] - y[0]) * (gx - x[2]) + (x[0] - x[2]) * (gy - y[2])) / d
        c = 1.0 - a - b
        inside = (a >= -0.02) & (b >= -0.02) & (c >= -0.02)  # a little over the edge, so seams are covered
        if not inside.any():
            continue
        v = vertices[f]
        p = a[..., None] * v[0] + b[..., None] * v[1] + c[..., None] * v[2]
        pos[gy[inside], gx[inside]] = p[inside]
        mask[gy[inside], gx[inside]] = True
    return pos, mask


def paint(points, colours, opacity, spread, where, k=8):
    """The colour at each place in `where`: a blend of the k nearest coloured points, nearer and more solid ones counting more."""
    from scipy.spatial import cKDTree
    dist, idx = cKDTree(points).query(where, k=k, workers=-1)
    s = np.maximum(spread[idx] * 2.0, 1e-4)
    w = opacity[idx] * np.exp(-0.5 * (dist / s) ** 2) + 1e-9 / (dist ** 2 + 1e-9)
    w /= w.sum(axis=1, keepdims=True)
    return (colours[idx] * w[..., None]).sum(axis=1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--image", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--faces", type=int, default=40000, help="about how many triangles the finished mesh has")
    ap.add_argument("--texture", type=int, default=1024)
    ap.add_argument("--stats")
    args = ap.parse_args()
    t = time.time()
    pipe = load_pipeline()
    load = round(time.time() - t, 1)
    stats = make(pipe, args)
    stats["seconds"] = {"load": load, **stats["seconds"]}
    if args.stats:
        with open(args.stats, "w") as f:
            json.dump(stats, f)
    print(json.dumps(stats))


def make(pipe, args):
    """One model from one picture with a pipeline that is already loaded (bench_shape.py keeps one loaded between models)."""
    seconds = {}
    t = time.time()
    torch.cuda.reset_peak_memory_stats()
    image = Image.open(args.image)
    out = pipe.run(image, seed=args.seed, formats=["mesh", "gaussian"])
    # The picture with its background cut away, for finding which way the model faces (facing.py).
    # The pipeline has just done the same cut for itself; a failure here only means the model is not turned.
    try:
        import rembg
        cut = np.asarray(rembg.remove(image.convert("RGB"), session=pipe.rembg_session).convert("RGBA"), np.float32) / 255
    except Exception as err:  # noqa: BLE001
        print(f"no cut-out of the picture: {err}", file=sys.stderr)
        cut = None
    mesh, cloud = out["mesh"][0], out["gaussian"][0]
    if not mesh.success:
        raise SystemExit("TRELLIS made no mesh from this picture")
    vertices = mesh.vertices.detach().float().cpu().numpy()
    faces = mesh.faces.detach().cpu().numpy()
    points = cloud.get_xyz.detach().float().cpu().numpy()
    colours = np.clip(cloud.get_features.detach().float().cpu().numpy()[:, 0, :3] * C0 + 0.5, 0, 1)
    opacity = cloud.get_opacity.detach().float().cpu().numpy()[:, 0]
    spread = cloud.get_scaling.detach().float().cpu().numpy().mean(axis=1)
    peak = torch.cuda.max_memory_allocated() // (1024 * 1024)
    raw_faces = len(faces)
    del out, mesh, cloud
    torch.cuda.empty_cache()
    seconds["generate"] = round(time.time() - t, 1); t = time.time()

    import fast_simplification
    import trimesh
    import xatlas
    import cv2
    if len(faces) > args.faces:
        vertices, faces = fast_simplification.simplify(vertices, faces, target_count=args.faces)
    vertices, faces = keep_large_pieces(np.asarray(vertices, np.float32), np.asarray(faces, np.int64))
    vmap, faces, uvs = xatlas.parametrize(vertices, faces)
    vertices = vertices[vmap]
    seconds["mesh"] = round(time.time() - t, 1); t = time.time()

    solid = opacity > 0.1
    where, mask = texel_positions(vertices, faces, uvs, args.texture)
    texture = np.zeros((args.texture, args.texture, 3), np.float32)
    texture[mask] = paint(points[solid], colours[solid], opacity[solid], spread[solid], where[mask])
    texture = (np.clip(texture, 0, 1) * 255).astype(np.uint8)
    texture = cv2.inpaint(texture, (~mask).astype(np.uint8), 3, cv2.INPAINT_TELEA)  # colour the gaps between patches
    seconds["texture"] = round(time.time() - t, 1); t = time.time()

    # TRELLIS is z-up; glTF is y-up. Then stand the model on the ground.
    upright = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], np.float32)
    vertices = vertices @ upright
    # TRELLIS puts the front anywhere. Turn the model so its front faces +Z, where glTF and viewers expect it.
    try:
        import facing
        front = facing.find_front(points[solid] @ upright, colours[solid], cut)
        vertices = facing.turn(vertices, front["yawDeg"]).astype(np.float32)
    except Exception as err:  # noqa: BLE001
        print(f"left facing as made: {err}", file=sys.stderr)
        front = {"yawDeg": 0.0, "method": "left as made", "match": 0.0, "mirror": 0.0}
    seconds["facing"] = round(time.time() - t, 1); t = time.time()
    vertices[:, 1] -= vertices[:, 1].min()
    material = trimesh.visual.material.PBRMaterial(roughnessFactor=1.0, metallicFactor=0.0, baseColorTexture=Image.fromarray(texture))
    result = trimesh.Trimesh(vertices, faces, visual=trimesh.visual.TextureVisuals(uv=uvs, material=material), process=False)
    _ = result.vertex_normals  # so the file carries smooth normals
    result.export(args.out)
    seconds["export"] = round(time.time() - t, 1)

    return {"seconds": seconds, "peakVramMb": int(peak), "rawFaces": int(raw_faces), "faces": int(len(faces)), "vertices": int(len(vertices)), "texture": args.texture, "facing": front}


if __name__ == "__main__":
    main()
