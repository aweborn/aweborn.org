"""
Which way a finished model faces, so it can be turned to face forward (+Z, the
way glTF and <model-viewer> expect a front).

TRELLIS does not put the front anywhere in particular: of the first seven
models, three faced the viewer, two stood sideways and one had its back turned
(MODEL3D.md). What is known is the reference picture, which the recipe asks to
be drawn "three-quarter from the front". So:

  1. The model's coloured points are drawn small from every side, and the side
     that looks most like the reference picture is where the picture's camera
     stood. The front is within a quarter turn of that.
  2. Most things with a front are the same left and right. If the model has one
     clear upright mirror plane, the front lies in it, and of its two ends the
     one nearer the camera of step 1 is taken.
  3. With no clear mirror plane (a lantern, a figure holding a long rod), the
     model is turned to face the way its picture did.

numpy and PIL only, no card: a few tenths of a second.
"""
import numpy as np
from PIL import Image

SIDE = 64          # the small pictures compared in step 1
STEPS = 24         # camera positions around the model: every 15 degrees
ELEVATION = 12.0   # the recipe asks for a view from slightly above
GRID = 24          # voxels a side for the mirror test


def _camera(yaw_deg):
    """Where the camera stands for a view turned by yaw, as a direction from the model (y is up)."""
    a = np.radians(yaw_deg)
    return np.array([-np.sin(a), 0.0, np.cos(a)])


def _rotation(yaw_deg, elevation_deg=0.0):
    a, e = np.radians(yaw_deg), np.radians(elevation_deg)
    turn = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
    tilt = np.array([[1, 0, 0], [0, np.cos(e), -np.sin(e)], [0, np.sin(e), np.cos(e)]])
    return tilt @ turn


def _fit(xy_lo, xy_hi):
    """Scale and offset that put a box in the middle of the small picture, keeping its shape."""
    scale = (SIDE - 4) / max(float((xy_hi - xy_lo).max()), 1e-9)
    return scale, (xy_lo + xy_hi) / 2


def small_view(points, colours, yaw_deg):
    """The model from one side: (mask, colour picture), SIDE x SIDE, the nearest point winning each pixel."""
    p = points @ _rotation(yaw_deg, ELEVATION).T
    scale, mid = _fit(p[:, :2].min(0), p[:, :2].max(0))
    px = np.clip(np.round((p[:, 0] - mid[0]) * scale + SIDE / 2).astype(int), 0, SIDE - 1)
    py = np.clip(np.round(SIDE / 2 - (p[:, 1] - mid[1]) * scale).astype(int), 0, SIDE - 1)
    order = np.argsort(p[:, 2], kind="stable")  # far first
    flat = (py * SIDE + px)[order]
    _, first_from_end = np.unique(flat[::-1], return_index=True)
    keep = len(flat) - 1 - first_from_end
    mask = np.zeros(SIDE * SIDE, bool)
    picture = np.zeros((SIDE * SIDE, 3), np.float32)
    mask[flat[keep]] = True
    picture[flat[keep]] = colours[order][keep]
    return mask.reshape(SIDE, SIDE), picture.reshape(SIDE, SIDE, 3)


def small_reference(rgba):
    """The reference picture's subject, cut to its own outline and fitted the same way as small_view."""
    rgba = np.asarray(rgba, np.float32)
    if rgba.max() > 1.5:
        rgba = rgba / 255
    alpha = rgba[:, :, 3] > 0.5
    if not alpha.any():
        return None
    ys, xs = np.nonzero(alpha)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    h, w = y1 - y0, x1 - x0
    scale = (SIDE - 4) / max(h, w)
    nh, nw = max(1, int(round(h * scale))), max(1, int(round(w * scale)))
    crop = Image.fromarray((np.clip(rgba[y0:y1, x0:x1], 0, 1) * 255).astype(np.uint8)).resize((nw, nh), Image.BILINEAR)
    canvas = Image.new("RGBA", (SIDE, SIDE), (0, 0, 0, 0))
    canvas.paste(crop, ((SIDE - nw) // 2, (SIDE - nh) // 2))
    out = np.asarray(canvas, np.float32) / 255
    return out[:, :, 3] > 0.5, out[:, :, :3]


def likeness(view, reference):
    """How alike two small pictures are: the overlap of their outlines, less how far their colours are apart where both are."""
    (m1, c1), (m2, c2) = view, reference
    both, either = m1 & m2, m1 | m2
    if not both.any():
        return -1.0
    return float(both.sum() / either.sum() - 0.6 * np.abs(c1[both] - c2[both]).mean())


def picture_camera(points, colours, rgba):
    """Step 1. Returns (yaw of the view most like the picture, its score), or (None, 0) with no usable picture."""
    reference = small_reference(rgba)
    if reference is None:
        return None, 0.0
    scores = [likeness(small_view(points, colours, 360.0 * i / STEPS), reference) for i in range(STEPS)]
    best = int(np.argmax(scores))
    return 360.0 * best / STEPS, float(scores[best])


def mirror_plane(points, colours):
    """
    Step 2. Tries upright mirror planes through the model's middle, every 5 degrees.
    Returns (each plane's normal angle in degrees, how well each mirrors the model, 0..1).
    Shape and colour both count: a standing figure's shape is nearly the same front and back,
    but its face is not on the back of its head.
    """
    # The middle is where most of the model is, not the middle of its box: a staff or a tail held
    # out to one side must not drag the plane away from the body.
    centre = np.median(points, axis=0)
    half = float(np.abs(points - centre).max()) * 1.02 + 1e-9
    q = (points - centre) / half  # into -1..1

    def cells(p):
        g = np.floor((p + 1) / 2 * GRID).astype(np.int64)
        inside = ((g >= 0) & (g < GRID)).all(axis=1)
        flat = g[inside, 0] * GRID * GRID + g[inside, 1] * GRID + g[inside, 2]
        ids, where = np.unique(flat, return_inverse=True)
        count = np.bincount(where, minlength=len(ids))[:, None]
        mean = np.stack([np.bincount(where, weights=colours[inside, k], minlength=len(ids)) for k in range(3)], axis=1) / count
        return ids, mean

    own, own_colour = cells(q)
    angles = np.arange(0.0, 180.0, 5.0)
    scores = []
    for phi in angles:
        n = np.array([np.cos(np.radians(phi)), 0.0, np.sin(np.radians(phi))])
        other, other_colour = cells(q - 2 * (q @ n)[:, None] * n[None, :])
        _, a, b = np.intersect1d(own, other, assume_unique=True, return_indices=True)
        shape = len(a) / max(1, len(own) + len(other) - len(a))
        apart = float(np.abs(own_colour[a] - other_colour[b]).mean()) if len(a) else 1.0
        scores.append(shape - 0.8 * apart)
    return angles, np.array(scores)


def find_front(points, colours, rgba, max_points=60000, seed=0):
    """
    points (N, 3) with y up, colours (N, 3) in 0..1, rgba: the reference picture with its background cut away.
    Returns {"yawDeg": turn the model by this about the up axis and its front faces +Z, "method", "match", "mirror"}.
    """
    points, colours = np.asarray(points, np.float64), np.asarray(colours, np.float32)
    if len(points) > max_points:
        pick = np.random.default_rng(seed).choice(len(points), max_points, replace=False)
        points, colours = points[pick], colours[pick]
    camera_yaw, match = picture_camera(points, colours, rgba) if rgba is not None else (None, 0.0)
    angles, scores = mirror_plane(points, colours)
    mirror = float(scores.max())
    clear = mirror >= 0.45 and mirror - float(np.median(scores)) >= 0.06
    front = None
    if clear:
        # A standing figure is nearly the same front and back as well as left and right, so more than one plane
        # can mirror it well. Of the planes about as good as the best, the one whose ends point most nearly at
        # the picture's camera is the left-right one: the picture was drawn from the front.
        good = angles[scores >= mirror - 0.08]
        ends = [np.array([-np.sin(np.radians(phi)), 0.0, np.cos(np.radians(phi))]) for phi in good]
        if camera_yaw is None:
            front, method = ends[int(np.argmax(scores[scores >= mirror - 0.08]))], "mirror, no picture"
        else:
            camera = _camera(camera_yaw)
            towards = [abs(float(e @ camera)) for e in ends]
            best = int(np.argmax(towards))
            if towards[best] >= 0.6:  # within about 50 degrees of the camera: believable for a three-quarter view
                front, method = ends[best] * (1 if ends[best] @ camera >= 0 else -1), "mirror"
    if front is None:
        if camera_yaw is None:
            return {"yawDeg": 0.0, "method": "left as made", "match": 0.0, "mirror": round(mirror, 3)}
        front, method = _camera(camera_yaw), "picture"
    yaw = float(np.degrees(np.arctan2(-front[0], front[2])))
    return {"yawDeg": round(yaw, 1), "method": method, "match": round(match, 3), "mirror": round(mirror, 3)}


def turn(vertices, yaw_deg):
    """The model turned about the up axis by yaw: what find_front called the front now faces +Z."""
    return np.asarray(vertices) @ _rotation(yaw_deg).T.astype(np.asarray(vertices).dtype)
