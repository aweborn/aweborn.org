"""
Four plain pictures of a finished GLB, for the 18+ check (src/worker.ts).

    views.py --glb model.glb --out dir [--size 512]

Writes dir/view0.png .. view3.png: front, back and both three-quarters, turned
about the up axis and seen from slightly above, and view4.png: a closer look at
the head and shoulders. The judge looks at these before an 18+ model is handed
over, so what is drawn is the finished file itself, in its rest pose, with its
own texture, lit like a statue in a studio: a soft key light, a pale backdrop
and a shadow on the floor, so that a face and a build can be read.

No renderer and no card: points are scattered over the surface, coloured from
the texture, lit by one soft light and dropped onto the picture nearest last.
That keeps the box free of the research-only rasterisers (MODEL3D.md).
The first drawing was flat, on plain grey; the judge read two figures in their
fifties and sixties as possibly young from it (MODEL3D.md, second run).
"""
import argparse
import os

import numpy as np
import trimesh
from PIL import Image, ImageFilter

POINTS = 2_500_000
YAWS = (0.0, 180.0, 45.0, -45.0)
ELEVATION = 8.0
SIZE = 768
# A studio look, so the judge sees a lit statue and not a flat cut-out: a soft key light from the upper
# left, a weaker fill from the right, a little light from above, a pale backdrop and a soft shadow on the floor.
KEY = np.array([-0.45, 0.55, 0.70]); KEY /= np.linalg.norm(KEY)
FILL = np.array([0.70, 0.15, 0.55]); FILL /= np.linalg.norm(FILL)
TOP = np.array([0.0, 1.0, 0.0])
# The closer view frames the top of the figure: from this fraction of its height to the top.
HEAD = (0.66, 1.0)


def surface_points(mesh, count, rng):
    """Points spread evenly over a mesh, with a colour and a smooth normal each."""
    empty = (np.zeros((0, 3)), np.zeros((0, 3)), np.zeros((0, 3)))
    tri = mesh.triangles
    if len(tri) == 0:
        return empty
    area = mesh.area_faces
    total = area.sum()
    if not np.isfinite(total) or total <= 0:
        return empty
    face = rng.choice(len(tri), size=count, p=area / total)
    r1, r2 = np.sqrt(rng.random(count)), rng.random(count)
    bary = np.stack([1 - r1, r1 * (1 - r2), r1 * r2], axis=1)
    points = np.einsum("nk,nkd->nd", bary, tri[face])
    # Normals blended across each triangle from its corners, so the surface reads as rounded, not faceted.
    normals = np.einsum("nk,nkd->nd", bary, np.asarray(mesh.vertex_normals)[mesh.faces[face]])
    length = np.linalg.norm(normals, axis=1, keepdims=True)
    normals = np.where(length > 1e-9, normals / np.maximum(length, 1e-9), mesh.face_normals[face])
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


def backdrop(size, horizon):
    """A pale studio wall that darkens a little toward the corners, and a floor below the horizon line."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / (size - 1)
    wall = 0.86 - 0.10 * ((x - 0.5) ** 2 + (y - 0.42) ** 2) / 0.43
    floor = 0.74 + 0.10 * (y - horizon) / max(1 - horizon, 1e-6)
    blend = np.clip((y - horizon) / 0.03 + 0.5, 0, 1)  # a soft line where wall meets floor
    grey = wall * (1 - blend) + floor * blend
    return np.stack([grey * 0.985, grey * 0.99, grey], axis=2)


def draw(points, normals, colour, yaw, size, window=None):
    """
    One picture. `window` is (lowest, highest) as fractions of the figure's height to frame, for the
    closer view of the head and shoulders; unset frames the whole figure with its floor shadow.
    """
    a, e = np.radians(yaw), np.radians(ELEVATION)
    turn = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
    tilt = np.array([[1, 0, 0], [0, np.cos(e), -np.sin(e)], [0, np.sin(e), np.cos(e)]])
    m = tilt @ turn
    p, n = points @ m.T, normals @ (tilt @ turn).T
    facing = np.where(n[:, 2:3] < 0, -n, n)  # two-sided: a flipped face is lit like its front
    key = np.clip(facing @ KEY, 0, 1)
    fill = np.clip(facing @ FILL, 0, 1)
    top = np.clip(facing @ (tilt @ TOP), 0, 1)
    rim = (1 - np.clip(facing[:, 2], 0, 1)) ** 3
    shade = 0.30 + 0.62 * key + 0.20 * fill + 0.10 * top - 0.10 * rim
    lo, hi = p[:, :2].min(0), p[:, :2].max(0)
    floor_y = points[:, 1].min()
    if window is not None:
        height = points[:, 1].max() - floor_y
        inside = (points[:, 1] >= floor_y + window[0] * height) & (points[:, 1] <= floor_y + window[1] * height)
        if inside.sum() < 1000:
            inside = np.ones(len(points), bool)
        lo, hi = p[inside, :2].min(0), p[inside, :2].max(0)
        fit = 0.80
    else:
        fit = 0.78
    scale = (size * fit) / max(float((hi - lo).max()), 1e-9)
    mid = (lo + hi) / 2
    to_px = lambda q: (np.round((q[:, 0] - mid[0]) * scale + size / 2).astype(int), np.round(size * 0.48 - (q[:, 1] - mid[1]) * scale).astype(int))
    image = backdrop(size, 0.62 if window is None else 2.0)
    if window is None:
        # The floor shadow: every point dropped straight down onto the floor, softened, darkest under the figure.
        ground = points.copy(); ground[:, 1] = floor_y
        gx, gy = to_px(ground @ m.T)
        ok = (gx >= 0) & (gx < size) & (gy >= 0) & (gy < size)
        mask = np.zeros((size, size), np.float32)
        mask[gy[ok], gx[ok]] = 1.0
        soft = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(size / 55)), np.float32) / 255
        image = image * (1 - 0.38 * soft[:, :, None])
    px, py = to_px(p)
    depth, rgb = p[:, 2].astype(np.float32), np.clip(colour * shade[:, None], 0, 1).astype(np.float32)
    if window is not None:
        # Closer in, the points are further apart than the pixels: each is drawn as a small square so no gaps show.
        near = (px >= -3) & (px < size + 3) & (py >= -3) & (py < size + 3)
        px, py, depth, rgb = px[near], py[near], depth[near], rgb[near]
        reach = np.arange(-1, 3)
        dx, dy = (g.ravel() for g in np.meshgrid(reach, reach))
        px, py = (px[:, None] + dx[None, :]).ravel(), (py[:, None] + dy[None, :]).ravel()
        depth, rgb = np.repeat(depth, len(dx)), np.repeat(rgb, len(dx), axis=0)
    ok = (px >= 0) & (px < size) & (py >= 0) & (py < size)
    order = np.argsort(depth[ok], kind="stable")  # far first; the nearest point is written last
    px, py = px[ok][order], py[ok][order]
    rgb = rgb[ok][order]
    flat = py * size + px
    _, first_from_end = np.unique(flat[::-1], return_index=True)  # the last (nearest) point of each pixel
    keep = len(flat) - 1 - first_from_end
    image = image.reshape(size * size, 3)
    image[flat[keep]] = rgb[keep]
    return Image.fromarray((np.clip(image, 0, 1) * 255).astype(np.uint8).reshape(size, size, 3))


def detail(picture):
    """How much fine light-and-dark a picture holds. A face has more of it than the back of a head."""
    grey = np.asarray(picture.convert("L"), np.float32)
    return float(np.abs(np.diff(grey, axis=0)).mean() + np.abs(np.diff(grey, axis=1)).mean())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--glb", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--size", type=int, default=SIZE)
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
    # A closer look at the top of the figure, so the age questions see a face. Which way a model faces is
    # not known (it follows the reference picture), so the side with more detail in it is taken as the face.
    heads = [draw(points, normals, colour, yaw, args.size, window=HEAD) for yaw in (0.0, 180.0)]
    max(heads, key=detail).save(os.path.join(args.out, "view4.png"))


if __name__ == "__main__":
    main()
