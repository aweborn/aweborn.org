"""
Four plain pictures of a finished GLB, for the 18+ check (src/worker.ts).

    views.py --glb model.glb --out dir [--size 512]

Writes dir/view0.png .. view3.png: front, back and both three-quarters, turned
about the up axis and seen from slightly above. The judge looks at these before
an 18+ model is handed over, so what is drawn is the finished file itself, in
its rest pose, with its own texture.

No renderer and no card: points are scattered over the surface, coloured from
the texture, lit by one soft light and dropped onto the picture nearest last.
That keeps the box free of the research-only rasterisers (MODEL3D.md).
"""
import argparse
import os

import numpy as np
import trimesh
from PIL import Image

POINTS = 1_500_000
BACKGROUND = (205, 208, 212)
YAWS = (0.0, 180.0, 45.0, -45.0)
ELEVATION = 12.0


def surface_points(mesh, count, rng):
    """Points spread evenly over a mesh, with a colour and a normal each."""
    tri = mesh.triangles
    if len(tri) == 0:
        return np.zeros((0, 3)), np.zeros((0, 3)), np.zeros((0, 3))
    area = mesh.area_faces
    total = area.sum()
    if not np.isfinite(total) or total <= 0:
        return np.zeros((0, 3)), np.zeros((0, 3)), np.zeros((0, 3))
    face = rng.choice(len(tri), size=count, p=area / total)
    r1, r2 = np.sqrt(rng.random(count)), rng.random(count)
    bary = np.stack([1 - r1, r1 * (1 - r2), r1 * r2], axis=1)
    points = np.einsum("nk,nkd->nd", bary, tri[face])
    normals = mesh.face_normals[face]
    colour = np.full((count, 3), 0.7)
    visual = mesh.visual
    material = getattr(visual, "material", None)
    uv = getattr(visual, "uv", None)
    texture = getattr(material, "baseColorTexture", None) if material is not None else None
    if texture is None and material is not None:
        texture = getattr(material, "image", None)
    if texture is not None and uv is not None and len(uv) == len(mesh.vertices):
        img = np.asarray(texture.convert("RGB"), np.float32) / 255
        at = np.einsum("nk,nkd->nd", bary, uv[mesh.faces[face]])
        h, w = img.shape[:2]
        x = np.clip(np.round((at[:, 0] % 1.0) * (w - 1)).astype(int), 0, w - 1)
        y = np.clip(np.round((1 - (at[:, 1] % 1.0)) * (h - 1)).astype(int), 0, h - 1)
        colour = img[y, x]
    elif material is not None and getattr(material, "baseColorFactor", None) is not None:
        factor = np.asarray(material.baseColorFactor, np.float32)[:3]
        colour = np.tile(factor / (255 if factor.max() > 1 else 1), (count, 1))
    elif hasattr(visual, "vertex_colors") and len(visual.vertex_colors) == len(mesh.vertices):
        vc = np.asarray(visual.vertex_colors, np.float32)[:, :3] / 255
        colour = np.einsum("nk,nkd->nd", bary, vc[mesh.faces[face]])
    return points, normals, colour


def draw(points, normals, colour, yaw, size):
    a, e = np.radians(yaw), np.radians(ELEVATION)
    turn = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
    tilt = np.array([[1, 0, 0], [0, np.cos(e), -np.sin(e)], [0, np.sin(e), np.cos(e)]])
    m = tilt @ turn
    p, n = points @ m.T, normals @ m.T
    light = np.array([0.35, 0.5, 0.8]); light /= np.linalg.norm(light)
    shade = 0.5 + 0.5 * np.abs(n @ light)  # two-sided: a flipped face is not drawn black
    lo, hi = p[:, :2].min(0), p[:, :2].max(0)
    scale = (size * 0.88) / max(float((hi - lo).max()), 1e-9)
    mid = (lo + hi) / 2
    px = np.round((p[:, 0] - mid[0]) * scale + size / 2).astype(int)
    py = np.round(size / 2 - (p[:, 1] - mid[1]) * scale).astype(int)
    ok = (px >= 0) & (px < size) & (py >= 0) & (py < size)
    order = np.argsort(p[ok, 2], kind="stable")  # far first; the nearest point is written last
    px, py = px[ok][order], py[ok][order]
    rgb = np.clip(colour[ok][order] * shade[ok][order, None], 0, 1)
    flat = py * size + px
    # Keep the last (nearest) point for each pixel.
    _, first_from_end = np.unique(flat[::-1], return_index=True)
    keep = len(flat) - 1 - first_from_end
    image = np.empty((size * size, 3), np.uint8)
    image[:] = BACKGROUND
    image[flat[keep]] = (rgb[keep] * 255).astype(np.uint8)
    return Image.fromarray(image.reshape(size, size, 3))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--glb", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--size", type=int, default=512)
    args = ap.parse_args()
    scene = trimesh.load(args.glb, force="scene")
    meshes = [m for m in scene.dump(concatenate=False) if isinstance(m, trimesh.Trimesh) and len(m.faces)]
    if not meshes:
        raise SystemExit("no mesh in the file")
    rng = np.random.default_rng(0)
    areas = np.array([m.area for m in meshes])
    parts = [surface_points(m, max(1000, int(POINTS * a / areas.sum())), rng) for m, a in zip(meshes, areas)]
    points, normals, colour = (np.concatenate([p[i] for p in parts]) for i in range(3))
    if len(points) == 0:
        raise SystemExit("the mesh has no surface")
    os.makedirs(args.out, exist_ok=True)
    for i, yaw in enumerate(YAWS):
        draw(points, normals, colour, yaw, args.size).save(os.path.join(args.out, f"view{i}.png"))


if __name__ == "__main__":
    main()
