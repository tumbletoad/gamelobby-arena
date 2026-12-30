"""Drawn shapes for the sprite sheet: flashes, sparks, drops, solid bits and the sheet of water, and the sheet of marks.

    node tools/forge/blender.mjs --light tools/forge/effects/shapes.py <out folder>
"""
import sys, os
import numpy as np
from lib import image

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
out = args[0]
which = args[1].split(',') if len(args) > 1 else ['sprites', 'water', 'marks']
os.makedirs(out, exist_ok=True)
S, OVER = 256, 3
R = S * OVER
line = (np.arange(R) + 0.5) / R * 2 - 1
x, y = np.meshgrid(line, -line)
r, a = np.hypot(x, y), np.arctan2(y, x)


def smooth(low, high, v):
    t = np.clip((v - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def field(seed, low, high, power=1.0, n=R):
    """Tiling noise with periods between two counts per picture, zero mean, unit spread."""
    rng = np.random.default_rng(seed)
    f = np.fft.rfft2(rng.standard_normal((n, n)))
    size = np.hypot(np.fft.fftfreq(n, 1 / n)[:, None], np.fft.rfftfreq(n, 1 / n)[None])
    size[0, 0] = 1
    v = np.fft.irfft2(f * size ** -power * (size >= low) * (size <= high), s=(n, n))
    return v / v.std()


def around(seed, low, high, power=0.7):
    """Noise over the angle."""
    rng = np.random.default_rng(seed)
    v = sum(np.cos(a * k + rng.uniform(0, 6.283)) * rng.normal() * k ** -power for k in range(low, high))
    return v / v.std()


def blur(m, radius):
    f = np.fft.rfft2(m)
    fy, fx = np.fft.fftfreq(m.shape[0])[:, None], np.fft.rfftfreq(m.shape[1])[None]
    return np.fft.irfft2(f * np.exp(-2 * (np.pi * radius) ** 2 * (fx * fx + fy * fy)), s=m.shape)


def small(m):
    return m.reshape(S, OVER, S, OVER, *m.shape[2:]).mean((1, 3))


def guard(m):
    """Nothing may touch the border of its cell."""
    e = np.maximum(abs(x), abs(y))
    return m * np.clip((0.985 - e) * 22, 0, 1)


def save(name, alpha, lean=None, open_=None):
    alpha = guard(np.clip(alpha, 0, 1))
    cx, cy = lean if lean is not None else (np.zeros_like(alpha), np.zeros_like(alpha))
    o = np.ones_like(alpha) if open_ is None else open_
    m = np.stack([0.5 + 0.5 * np.clip(cx, -1, 1), 0.5 + 0.5 * np.clip(cy, -1, 1), np.clip(o, 0, 1), alpha], 2)
    image.write(os.path.join(out, name + '.png'), small(m))


def relief(height, scale):
    """Direction in which a height map leans, and how open it is."""
    gy, gx = np.gradient(height, 2 / R)
    nx, ny = -gx * scale, gy * scale
    n = np.sqrt(nx * nx + ny * ny + 1)
    return (nx / n, ny / n), 1 / n


def sprites():
    save('glow', np.clip(np.exp(-r * r * 5.5) - 0.004, 0, 1) * smooth(1, 0.8, r))
    # A grain that flies upwards: hot head, tail that thins out.
    tail = np.clip((y + 1) / 1.75, 0, 1)
    wide = 0.05 + 0.5 * tail ** 1.6
    save('spark', np.exp(-(x / wide) ** 2 * 2.4) * tail ** 1.3 * smooth(0.96, 0.7, y))
    save('needle', np.exp(-(x / 0.42) ** 2 * 2.6) * smooth(-1, -0.2, y) * smooth(1, 0.55, y))
    # A drop of water is dark in the middle and bright at the rim that faces the sky.
    d = np.hypot(x * 1.12, y) / 0.86
    ball = np.sqrt(np.clip(1 - d * d, 0, 1))
    save('drop', smooth(1, 0.86, d), (x * 0.9, y * 0.9), 0.35 + 0.5 * (1 - ball) + 0.75 * np.exp(-((x + 0.3) ** 2 + (y - 0.38) ** 2) / 0.03))
    ring = np.exp(-((r - 0.78) / 0.07) ** 2)
    save('bubble', ring * 0.85 + 0.1 * (r < 0.78) + np.exp(-((x + 0.32) ** 2 + (y - 0.36) ** 2) / 0.018), (x * 0.7, y * 0.7), 0.7 + 0 * r)
    save('ring', np.exp(-((r - 0.82) / 0.05) ** 2))
    spots = field(11, 5, 60, 0.6)
    m = np.clip(1 - r * 1.05, 0, 1) ** 0.8 * smooth(-0.6, 1.6, spots + 0.9 - r)
    save('mist', m, (x * 0.4, y * 0.4), 0.8 + 0 * r)
    # Torn sheets of burning gas. A few long tongues, many short ones, edges frayed by a warped angle.
    for i in range(4):
        warp = field(30 + i, 2, 14, 1.0) * 0.12 * smooth(0, 0.6, r)
        b = a + warp
        rng = np.random.default_rng(50 + i)
        reach = np.full_like(r, 0.2)
        for k in range(9 + i):
            at, wide, long = rng.uniform(-np.pi, np.pi), rng.uniform(0.07, 0.2), rng.uniform(0.35, 0.95) if k < 5 else rng.uniform(0.25, 0.5)
            off = np.angle(np.exp(1j * (b - at)))
            reach = np.maximum(reach, long * np.exp(-(off / wide) ** 2 * (0.4 + 0.6 * np.clip(r / long, 0, 1))))
        reach *= 1 + 0.12 * field(60 + i, 6, 40, 0.8)
        t = r / np.maximum(reach, 0.02)
        save(f'flash_{i}', np.clip(1.15 - t, 0, 1) ** 0.8 * (0.55 + 0.45 * np.exp(-(r / 0.3) ** 2)) + np.exp(-(r / 0.16) ** 2))
    for name, seed, stretch in (('crumb', 71, 1.1), ('splinter', 72, 3.6), ('sliver', 73, 1.5), ('flake', 74, 1.2)):
        edge = 0.72 + 0.1 * around(seed, 2, 7)
        body = np.hypot(x * stretch, y) / edge
        h = np.clip(1 - body, 0, 1) ** 0.5 + 0.1 * field(seed, 2, 9, 1.4)
        lean, o = relief(blur(h, 4), 0.6)
        save(name, smooth(1, 0.95, body), lean, o * 0.8)


def water():
    """A crown: a ring of thin jets thrown up and out. Each jet is a chain of drops that starts as a sheet and tears by itself."""
    rng = np.random.default_rng(4)
    count, frames = 26000, 16
    ang = rng.uniform(0, 2 * np.pi, count)
    k = np.arange(3, 26)
    phase, size = rng.uniform(0, 6.283, len(k)), rng.normal(size=len(k)) * k ** -0.35
    finger = sum(np.cos(ang * q + p) * s for q, p, s in zip(k, phase, size))
    finger /= finger.std()
    # Water gathers in the fingers.
    keep = rng.random(count) < np.clip(0.42 + 0.33 * finger, 0.06, 1)
    ang, finger = ang[keep], finger[keep]
    n = len(ang)
    late = rng.random(n) ** 1.3 * 0.34
    lift = (2.05 + 0.36 * finger + rng.normal(size=n) * 0.06) * (1 - late * 1.35)
    away = (0.62 + 0.09 * finger + rng.normal(size=n) * 0.03) * (1 - late * 0.4)
    ang = ang + rng.normal(size=n) * 0.012
    depth_order = np.sin(ang)
    for f in range(frames):
        t = 0.1 + f / (frames - 1) * 1.02
        own = np.clip(t - late, 0, None)
        dist = 0.2 + away * own * (1 - 0.18 * own)
        px, py = np.cos(ang) * dist, -0.92 + lift * own - 2.05 * own * own + depth_order * dist * 0.17
        alive = (own > 0) & (py > -0.93 + depth_order * dist * 0.17 - 0.02)
        # A sheet at first, separate drops at the end.
        thick = np.zeros((R // 2, R // 2))
        H = R // 2
        ix, iy = ((px + 1) / 2 * H).astype(int), ((1 - py) / 2 * H).astype(int)
        ok = alive & (ix >= 0) & (ix < H) & (iy >= 0) & (iy < H)
        np.add.at(thick, (iy[ok], ix[ok]), 1)
        spread = 5.2 - 2.6 * f / (frames - 1)
        thick = blur(thick, spread)
        level = 0.16 + 0.1 * f / (frames - 1)
        alpha = smooth(level * 0.55, level, thick) * (0.72 + 0.28 * smooth(level, level * 5, thick))
        height = np.minimum(blur(thick, 2.2) / level, 5) ** 0.5
        big = lambda m: np.repeat(np.repeat(m, 2, 0), 2, 1)
        lean, o = relief(blur(big(height), 3), 0.09)
        save(f'splash_{f:02d}', blur(big(alpha), 2), lean, 0.45 + 0.55 * o)


def marks():
    """Eight kinds, four of each. Alpha is cover, blue is how much of it is the dark inside, red and green lean the surface."""
    def mark(name, height, scale, inside, cover):
        lean, _ = relief(blur(height, 5), scale)
        save(name, cover, lean, inside)
    for i in range(4):
        q = 100 + i * 10
        # A chip out of concrete: a flat broken cone with facets, a dark hole for the pin and a pale broken rim.
        rng = np.random.default_rng(q)
        plan = 0.64 + 0.045 * around(q, 2, 6) + 0.045 * around(q + 1, 6, 26)
        facets = np.full_like(r, -9.0)
        for k in range(9):
            t = rng.uniform(0, 6.283); s = rng.uniform(0.7, 1.5)
            facets = np.maximum(facets, (x * np.cos(t) + y * np.sin(t)) * s - 0.62 * s * rng.uniform(0.75, 1.1))
        depth = np.clip(np.maximum(facets, (r - plan) * 1.2), -1, 0) + 0.012 * field(q, 4, 26, 1.1) * (r < plan)
        cover = smooth(plan, plan - 0.05, r)
        mark(f'chip_{i}', depth, 1.5, smooth(0.24, 0.13, r + 0.02 * field(q + 2, 3, 20)) + 0.28 * smooth(-0.1, -0.5, depth), cover)
        # Many small chips: wood, sand, soft things.
        spots = field(q + 3, 6, 24, 0.8)
        ring = 0.56 + 0.12 * around(q + 3, 2, 9)
        cover = smooth(0.35, 0.8, spots * 0.42 + (ring - r) * 2.8 + 0.2)
        mark(f'chips_{i}', -cover, 0.5, smooth(0.42, 0.16, r + 0.05 * spots) * 0.9 + 0.2, cover)
        # A dent in iron: round, with a raised lip where the paint has left.
        lip = np.exp(-((r - 0.5) / 0.09) ** 2)
        worn = 0.63 + 0.04 * around(q + 4, 4, 22)
        bare = smooth(worn + 0.04, worn - 0.04, r + 0.02 * field(q + 4, 8, 50))
        mark(f'dent_{i}', -0.75 * np.clip(1 - (r / 0.5) ** 2, 0, 1) + 0.16 * lip, 1.3, smooth(0.34, 0.12, r) * 0.85 + 0.35 * smooth(0.44, 0.3, r), bare)
        # Cracks in tile and glass: rays from the hit and broken rings between them.
        rays = np.full_like(r, 9.0)
        warp = 0.016 * field(q + 5, 2, 16, 0.7)
        ends = []
        for k in range(8 + i):
            t = (k + rng.uniform(-0.32, 0.32)) / (8 + i) * 6.283 - np.pi
            off = np.angle(np.exp(1j * (a + warp * r * 1.6 - t))) * r
            long = rng.uniform(0.5, 0.95); ends.append((t, long))
            rays = np.minimum(rays, abs(off) + 9 * np.clip(r - long, 0, 1))
        for ring in (0.24, 0.43):
            part = around(q + 6, 1, 7) > -0.2
            rays = np.minimum(rays, abs(r - ring * (1 + 0.12 * around(q + 7, 2, 8))) + 9 * (~part))
        crack = smooth(0.02, 0.006, rays - 0.008 * (1 - r))
        hole = smooth(0.13, 0.1, r + 0.02 * around(q + 8, 3, 9))
        broken = 0.24 + 0.04 * around(q + 9, 3, 11)
        shard = smooth(broken + 0.02, broken - 0.02, r)
        mark(f'crack_{i}', -shard * 0.4 - crack * 0.1, 1.2, np.maximum(crack, hole), np.clip(np.maximum(np.maximum(crack * 0.8, hole), shard * 0.85), 0, 1))
        # Soot, thrown out in rays by a burst.
        far = 0.7 + 0.075 * around(q + 5, 2, 14, 0.5) + 0.05 * around(q + 6, 14, 60, 0.3) * smooth(0.2, 0.7, r)
        soot = np.clip(1 - r / np.maximum(far, 0.2), 0, 1) ** 1.15 * (0.92 + 0.16 * field(q + 6, 2, 40, 1.1))
        soot = np.maximum(soot, 0.0) * smooth(0.0, 0.25, r + 0.1)
        mark(f'scorch_{i}', soot * 0.05, 0.1, np.ones_like(r), soot)
        # A shoe that slips along a wall: strokes that start hard and lift off.
        grain = field(q + 8, 20, 160, 0.3)
        rows = np.repeat(np.clip(field(q + 9, 6, 90, 0.2)[:, R // 2:R // 2 + 1], -2, 2), R, 1)
        # Every stroke starts and ends at its own place, inside the oval that the sole touches.
        sole = 0.44 * np.sqrt(np.clip(1 - (x * 0.95) ** 2, 0, 1))
        shape = smooth(sole, sole * 0.6 - 0.02, abs(y + 0.03 * field(q + 7, 1, 4, 1))) * smooth(-0.86 + 0.1 * rows, -0.62 + 0.1 * rows, x) * smooth(0.9 + 0.12 * rows, -0.3 + 0.12 * rows, x)
        mark(f'scuff_{i}', shape * 0, 0.1, np.ones_like(r), shape * smooth(-0.5, 1.4, rows + 0.5 * grain))
        # A wet patch with runs.
        runs = 0.6 + 0.16 * around(q + 1, 3, 16)
        mark(f'wet_{i}', r * 0, 0.1, np.ones_like(r), smooth(runs, runs - 0.12, r) * 0.7)
        # The crater of a burst: broken bed, rim of loose plates, cracks that run out.
        plan = 0.52 + 0.045 * around(q + 2, 2, 7) + 0.04 * around(q + 3, 7, 30)
        cells = field(q + 1, 3, 12, 1)
        bed = np.clip((r - plan) * 1.5, -0.55, 0) + 0.06 * np.round(cells * 1.4) * (r < plan) + 0.012 * field(q + 2, 6, 30, 1)
        cracks = np.full_like(r, 9.0)
        for k in range(11):
            t = (k + rng.uniform(-0.35, 0.35)) / 11 * 6.283 - np.pi
            cracks = np.minimum(cracks, abs(np.angle(np.exp(1j * (a + warp * 1.4 - t)))) * r + 9 * np.clip(r - rng.uniform(0.6, 0.97), 0, 1))
        crack = smooth(0.016, 0.005, cracks) * (r > plan * 0.8)
        cover = np.maximum(smooth(plan, plan - 0.03, r), crack * 0.8)
        mark(f'burst_{i}', bed, 1.1, np.clip(crack + smooth(0.3, 0.05, r) * 0.65 + 0.25 * smooth(-0.2, -0.5, bed), 0, 1), cover)


for one in which:
    {'sprites': sprites, 'water': water, 'marks': marks}[one]()
    print(one, flush=True)
