"""
The nebula sprite for the space scene (src/assets/cloud.webp). Aweborn's own: made here from
noise, not copied from anywhere. drei's <Clouds> draws it many times over, turned and tinted,
at 8 to 15% opacity, so what matters is a soft, billowy, irregular white puff.

  python3 scripts/dev/make-cloud-sprite.py src/assets/cloud.webp
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

N = 256
rng = np.random.default_rng(20261223)

def value_noise(cells, turn):
    """Smooth noise in 0..1 on the N x N sprite, about `cells` lattice cells across, with the
    lattice turned by `turn` radians so no two octaves line up (lined-up octaves show as streaks)."""
    size = 64
    g = rng.random((size, size))
    yy, xx = np.mgrid[0:N, 0:N] / N * cells
    u = xx * np.cos(turn) - yy * np.sin(turn) + 17.3
    v = xx * np.sin(turn) + yy * np.cos(turn) + 5.9
    iu = np.floor(u).astype(int); iv = np.floor(v).astype(int)
    fu = u - iu; fv = v - iv
    fu = fu * fu * fu * (fu * (fu * 6 - 15) + 10); fv = fv * fv * fv * (fv * (fv * 6 - 15) + 10)
    a = g[iv % size, iu % size]; b = g[iv % size, (iu + 1) % size]
    c = g[(iv + 1) % size, iu % size]; d = g[(iv + 1) % size, (iu + 1) % size]
    return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv

def fbm(first, octaves, billow=False):
    total = np.zeros((N, N)); amp = 1.0; norm = 0.0; cells = first
    for o in range(octaves):
        n = value_noise(cells, 0.5 + o * 1.13)
        if billow:
            n = 1 - np.abs(2 * n - 1)  # rounded lumps, like the tops of a cloud
        total += amp * n; norm += amp; amp *= 0.5; cells *= 2.03
    return total / norm

y, x = np.mgrid[0:N, 0:N]
cx = (x - N / 2 + 0.5) / (N / 2); cy = (y - N / 2 + 0.5) / (N / 2)
# An outline that wanders: the distance from the middle, pushed in and out by slow noise
warp = (fbm(3, 4) - 0.5) * 0.75
r = np.hypot(cx * 0.98, cy * 1.04) + warp
edge = np.clip((1.02 - r) / 0.60, 0, 1)
edge = edge * edge * (3 - 2 * edge)
lumps = fbm(4, 6, billow=True)          # the big rounded masses
fine = fbm(11, 4, billow=True)          # the cauliflower on top of them
density = np.clip(lumps * 1.15 - 0.18, 0, 1) * (0.72 + 0.28 * fine)
# Thick in the middle, thinning unevenly toward the outline so it frays instead of ending in a line
alpha = np.clip(edge ** 0.8 * (0.46 + 0.80 * density) - (1 - edge) ** 2 * fbm(8, 4) * 0.5, 0, 1)
# Nothing may touch the border of the sprite, or its square would show
border = np.clip((1.0 - np.maximum(np.abs(cx), np.abs(cy))) / 0.12, 0, 1)
alpha *= border * border * (3 - 2 * border)
# Nearly white where it is thick, greyer in the hollows between the masses: that is what gives it depth
shade = 0.70 + 0.30 * np.clip(density * 1.5, 0, 1) ** 0.8
rgb = np.clip(shade * 250, 0, 255)

img = np.zeros((N, N, 4), dtype=np.uint8)
img[..., 0] = rgb; img[..., 1] = rgb; img[..., 2] = np.clip(rgb + 2, 0, 255)
img[..., 3] = np.clip(alpha * 255, 0, 255)
out = Image.fromarray(img, "RGBA")
# a touch of blur takes the grid out of the finest noise
a = out.split()[3].filter(ImageFilter.GaussianBlur(0.7))
out.putalpha(a)
path = sys.argv[1] if len(sys.argv) > 1 else "cloud.webp"
out.save(path, "WEBP", quality=90, method=6, alpha_quality=92)
print(path, out.size)
