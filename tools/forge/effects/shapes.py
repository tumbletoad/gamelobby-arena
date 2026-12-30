"""Drawn shapes for the sprite sheet: sparks, drops and the sheet of water, and the sheet of marks. Gas and smoke come from gas.mjs.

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
    spots = field(11, 5, 60, 0.6)
    m = np.clip(1 - r * 1.05, 0, 1) ** 0.8 * smooth(-0.6, 1.6, spots + 0.9 - r)
    save('mist', m, (x * 0.4, y * 0.4), 0.8 + 0 * r)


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
        # Soot that settles after a burst. It lies like fog: thick in the middle, uneven all the way out, with no line and no ray in it.
        far = r / 0.78 + 0.03 * around(q + 5, 2, 7, 0.8) + 0.028 * field(q + 5, 3, 12, 0.9) + 0.045 * field(q + 6, 12, 90, 0.6)
        soot = 0.58 * smooth(0.72, 0.2, far) + 0.42 * smooth(1.12, 0.3, far)
        # Never even: the floor shows through more in one place than in the next, down to single grains.
        soot *= 0.9 + 0.06 * field(q + 6, 5, 30, 0.7) + 0.075 * field(q + 8, 24, 128, 0.3) + 0.1 * smooth(0.3, 0, far)
        # Single grains fall further than the rest.
        grains = smooth(2.2, 3.0, field(q + 7, 40, 128, 0.2)) * smooth(1.25, 0.85, far) * 0.5
        mark(f'scorch_{i}', soot * 0, 0.1, smooth(0.95, 0.4, far), np.maximum(soot, grains))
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
        # Where a burst broke the skin of the floor: broken bits that show by their edges alone, and short cracks that are black and glow for a moment. The soot around it reaches twice as far.
        rng = np.random.default_rng(q + 9)
        near, next_, own = shards(rng, 170)
        uneven = r + 0.05 * field(q + 1, 2, 8, 1) + 0.03 * field(q + 2, 8, 30, 0.8)
        deep = smooth(0.62, 0.1, uneven)
        tilt = (x - own[0]) * own[2] + (y - own[1]) * own[3]
        bed = -0.16 * deep + (0.05 * own[4] + 0.42 * tilt - 0.035 * smooth(0.02, 0, next_ - near)) * deep + 0.004 * field(q + 3, 20, 120, 0.6)
        crack = np.zeros_like(r)
        for k in range(5):
            way = rng.uniform(0, 6.283) if k > 2 else (k + rng.uniform(-0.4, 0.4)) / 3 * 6.283
            fissure(crack, rng, way, np.cos(way) * rng.uniform(0.02, 0.14), np.sin(way) * rng.uniform(0.02, 0.14), rng.uniform(0.34, 0.66), 0.013, k % 2)
        mark(f'burst_{i}', bed - 0.03 * crack, 1.4, np.maximum(crack, 0.32 * own[4]), np.maximum(smooth(0.7, 0.05, uneven) * (0.16 + 0.12 * smooth(0.025, 0, next_ - near) + 0.2 * own[4] ** 3), crack * 0.95))


def shards(rng, count):
    """Broken pieces of uneven size: the distance to the middle of the nearest and of the next one, and that middle with a lean and a height of its own."""
    middle = rng.uniform(-0.62, 0.62, (count, 2))
    near, next_, own = np.full_like(r, 9.0), np.full_like(r, 9.0), np.zeros(r.shape, int)
    for k, (u, v) in enumerate(middle):
        d = np.hypot(x - u, y - v)
        closer = d < near
        next_ = np.where(closer, near, np.minimum(next_, d))
        near = np.where(closer, d, near)
        own[closer] = k
    more = np.column_stack([middle, rng.normal(0, 0.45, (count, 2)), rng.uniform(0, 1, count)])
    return near, next_, more[own].transpose(2, 0, 1)


def fissure(onto, rng, way, u, v, long, wide, arms=0):
    """A crack in stone: straight bits with a kink between them. It is thin at both ends and stops short. An arm leaves at a wide angle."""
    gone, turn = 0.0, 0.0
    while gone < long:
        step = min(rng.uniform(0.05, 0.13), long - gone + 1e-3)
        turn = -0.6 * turn + rng.normal(0, 0.34)
        du, dv = np.cos(way + turn) * step, np.sin(way + turn) * step
        t = np.clip(((x - u) * du + (y - v) * dv) / (step * step), 0, 1)
        there = (gone + t * step) / long
        half = wide * np.clip(1 - there, 0, 1) ** 0.7 * (0.12 + 0.88 * smooth(0, 0.3, there))
        np.maximum(onto, np.clip((half - np.hypot(x - u - t * du, y - v - t * dv)) / 0.006 + 0.5, 0, 1) * smooth(0, 0.004, half), out=onto)
        u, v, gone = u + du, v + dv, gone + step
        if arms and gone > 0.3 * long and rng.random() < 0.35:
            arms -= 1
            fissure(onto, rng, way + rng.choice([-1, 1]) * rng.uniform(0.6, 1.0), u, v, (long - gone) * 0.7, wide * 0.65)


for one in which:
    {'sprites': sprites, 'water': water, 'marks': marks}[one]()
    print(one, flush=True)
