"""Marks to lay over other surfaces, with alpha: rust that ran from bolts, leaks with their lime, the green line of old
water, and worn paint without a single letter."""
import numpy as np
from lib.field import Field, F, mix, scale, step


def threads(f, r, x0, top, count, spread, length, thick, wander=0.010):
    """Water that ran down from one place: many thin threads that start together, stray and dry up one after the other."""
    clear = np.ones((f.n, f.n), F)
    y = np.arange(f.n) * f.px
    for _ in range(count):
        o = np.clip(r.normal(0, spread), -spread * 2.2, spread * 2.2)
        near = np.exp(-(o / (spread * 1.3)) ** 2)
        long = length * (0.12 + 0.88 * r.random() ** 1.5) * (0.35 + 0.65 * near)
        t = (y - top - r.random() ** 3 * 0.10 * length) / long
        path = x0 + o * (1 + 0.25 * np.clip(t, 0, 1)) + sum(r.normal(0, wander / q ** 1.3) * (np.sin(q * y * 6 + (p := r.random() * 6.28)) - np.sin(q * top * 6 + p)) for q in range(1, 7))
        w = thick * r.uniform(0.4, 1.6) * (1 - 0.45 * np.clip(t, 0, 1))
        s = r.uniform(0.25, 0.75) * step(0, 0.015, t) * np.clip(1 - t, 0, 1) ** 0.8
        k = int(np.ceil((spread * 3 + wander * 4) / f.px))
        c = int(x0 / f.px)
        cols = slice(max(0, c - k), min(f.n, c + k))
        clear[:, cols] *= 1 - s[:, None] * np.exp(-((f.x[:, cols] - path[:, None]) / w[:, None]) ** 2)
    return 1 - clear


def cells(f, salt, columns, tops):
    """Random generator, middle and top of every cell."""
    w = f.m / columns
    for j, top in enumerate(tops):
        for c in range(columns):
            yield f.rng(salt * 100 + j * 10 + c), (c + 0.5) * w, top + 0.02


def paint_marks():
    """Sixteen signs of half a metre, four by four. White, to be tinted by the colour of the vertices."""
    f = Field(2.0, seed=127)
    c = 0.5
    col, row = np.floor(f.x / c).astype(int), np.floor(f.y / c).astype(int)
    x, y = f.x - (col + 0.5) * c, (row + 0.5) * c - f.y              # y up, both -0.25..0.25
    rag = f.noise(1, 0.03, 0.002, 1.0) * 0.0009
    box = lambda px, py, w, h: np.minimum(w - np.abs(px), h - np.abs(py))
    ring = lambda px, py, a, b: np.minimum(np.hypot(px, py) - a, b - np.hypot(px, py))
    turn = lambda a: (x * np.cos(a) + y * np.sin(a), y * np.cos(a) - x * np.sin(a))
    slab = np.minimum(0.20 - np.abs(x), 0.20 - np.abs(y))
    stripe = lambda px, p: (p / 4 - np.abs((px + p / 4) % p - p / 2 + 0.0))
    chevron = lambda oy: np.minimum(0.035 - np.abs(y - oy + np.abs(x) * 0.8), 0.19 - np.abs(x))
    tri = np.minimum(y + 0.15, (0.2 - np.abs(x) * 1.732 - y) / 2)
    tri_in = np.minimum(y + 0.105, (0.115 - np.abs(x) * 1.732 - y) / 2)
    head = np.minimum((0.2 - y - np.abs(x)) / 1.414, y - 0.02)
    sun = np.maximum(0.085 - np.hypot(x, y), 0)
    a8 = (np.arctan2(y, x) + np.pi / 8) % (np.pi / 4) - np.pi / 8
    rad = np.hypot(x, y)
    ray = np.minimum(0.013 - np.abs(rad * np.sin(a8)), np.minimum(rad - 0.115, 0.185 - rad))
    wave = lambda oy: np.minimum(0.016 - np.abs(y - oy - 0.022 * np.sin(x * 2 * np.pi / 0.18)) * 0.8, 0.2 - np.abs(x))
    signs = [
        [np.minimum(stripe((x + y) / 1.414 + 5, 0.25 / 1.414), 0.075 - np.abs(y)), chevron(0.07), np.maximum(chevron(0.12), chevron(-0.02)), np.maximum(head, box(x, y + 0.09, 0.035, 0.115))],
        [box(x, y, 0.25 + 0.01, 0.025), box(x, y, 0.025, 0.26), ring(x, y, 0.15, 0.185), 0.09 - np.hypot(x, y)],
        [np.minimum(tri, -tri_in), np.maximum(wave(0.055), np.maximum(wave(0), wave(-0.055))), np.maximum(0.08 - rad, ray), np.maximum(box(*turn(np.pi / 4), 0.025, 0.2), box(*turn(-np.pi / 4), 0.025, 0.2))],
        [np.maximum(box(x + 0.12, y - 0.175, 0.055 + 0.03, 0.02), box(x + 0.185, y - 0.11, 0.02, 0.085)), np.minimum(stripe((x + y) / 1.414 + 5, 0.1 / 1.414), slab),
         np.maximum.reduce([box(x, y - o, 0.12, 0.018) for o in (-0.16, -0.08, 0, 0.08, 0.16)]), np.maximum(box(x + 0.14, y, 0.07, 0.025), box(x - 0.14, y, 0.07, 0.025))],
    ]
    d = np.full_like(x, -1)
    for j in range(4):
        for i in range(4):
            here = (row == j) & (col == i)
            d[here] = signs[j][i][here]
    d = d + rag
    ink = step(-0.0006, 0.0009, d)
    grain = f.noise(2, 0.02, 0.0025, 1.0)
    old = f.noise(3, 0.25, 0.004, 1.2)
    crack = f.cells(4, 0.012)
    gone = step(0.85, 1.35, grain * 0.55 + old * 0.75 + step(0.0012, 0.0, crack[1] - crack[0]) * 0.5)
    thin = step(-0.8, 1.8, old + grain * 0.4)
    scuffed = step(1.2, 2.4, f.noise(5, 0.06, 0.002, 1.0, (5, 1)))
    alpha = ink * (1 - gone * 0.96) * (0.94 - thin * 0.20 - scuffed * 0.3)
    base = scale(np.array([0.66, 0.64, 0.59]) * np.ones((f.n, f.n, 1), F), 1 - thin * 0.16 + grain * 0.025)
    base = mix(base, np.array([0.34, 0.31, 0.27]), np.clip(step(1.0, 2.2, f.noise(6, 0.2, 0.004, 1.2)) * 0.5 + scuffed * 0.25, 0, 1))
    return dict(base=base, alpha=np.clip(alpha, 0, 1), rough=np.clip(0.62 + thin * 0.15 + grain * 0.02, 0, 1), ao=np.ones_like(x))


def make():
    out = {}
    f = Field(2.0, 1024, seed=109)
    grain, break_ = f.noise(1, 0.03, 0.002, 0.9, (0.5, 3)), f.noise(2, 0.10, 0.004, 1.2, (0.6, 1.6))
    run, core = np.zeros((f.n, f.n), F), np.zeros((f.n, f.n), F)
    for r, x, top in cells(f, 3, 4, (0.0, 1.0)):
        wide, long = r.uniform(0.012, 0.040), r.uniform(0.45, 0.90)
        run = np.maximum(run, threads(f, r, x, top, int(16 + wide * 900), wide, long, 0.0055))
        blot = np.hypot((f.x - x) / (wide * 1.1), (f.y - top - 0.018) / (0.022 + wide * 0.4)) + grain * 0.16 + break_ * 0.12
        core = np.maximum(core, step(1.15, 0.45, blot) * (f.y > top - 0.012))
    run = np.clip(run * (0.92 + grain * 0.16 + break_ * 0.10), 0, 1)
    core = np.clip(core + step(0.55, 0.95, run) * 0.5, 0, 1)
    base = mix(np.array([0.245, 0.125, 0.058]), np.array([0.098, 0.044, 0.022]), core)
    base = scale(base, 1 + grain * 0.07 + break_ * 0.06)
    out['decal_rust'] = dict(base=base, alpha=np.clip(np.maximum(run * 0.95, core * 0.92), 0, 0.93), rough=np.full_like(run, 0.9), ao=np.ones_like(run))

    # Four long stains side by side. First a pale wash as wide as the leak, then the threads in which most of it ran.
    f = Field(2.0, 1024, seed=113)
    grain, break_ = f.noise(1, 0.04, 0.002, 0.9, (0.4, 3)), f.noise(2, 0.16, 0.004, 1.2, (0.4, 2.6))
    lines, fine = f.noise(3, 0.05, 0.003, 0.9, (0.30, 14)), f.noise(4, 0.012, 0.002, 0.7, (0.30, 14))
    wash, run, lime = (np.zeros((f.n, f.n), F) for _ in range(3))
    for c, (wide, long) in enumerate(((0.085, 1.90), (0.120, 1.30), (0.050, 1.65), (0.145, 1.85))):
        r, x, top = f.rng(400 + c), (c + 0.5) * 0.5, 0.012
        t = np.clip((f.y - top) / long, 0, 1)
        across = np.abs(f.x - x) / (wide * (1.05 - 0.45 * t)) + (lines * 0.16 + fine * 0.05) * (0.4 + t)
        reach = np.clip(1 - t * (1.05 + 0.30 * np.clip(lines, -1, 2)), 0, 1)
        film = step(1.35, 0.35, across) * reach ** 0.8 * step(0.0, 0.05, f.y - top)
        wash = np.maximum(wash, film * (0.62 + 0.38 * step(-1.2, 1.0, lines)))
        run = np.maximum(run, threads(f, r, x, top, int(150 * wide + 10), wide * 0.8, long * 0.85, 0.0075, 0.007))
        lime = np.maximum(lime, film * (1 - film) * 4 * step(-0.2, 1.6, lines + break_ * 0.4))
    run = np.clip(run * (0.9 + grain * 0.14 + break_ * 0.14), 0, 1)
    dark = mix(np.array([0.150, 0.138, 0.108]), np.array([0.060, 0.064, 0.042]), step(-0.6, 1.4, run * 1.6 + grain * 0.3 - 0.4))
    base = mix(dark, np.array([0.52, 0.50, 0.45]), np.clip(lime * 0.75 - run * 0.6, 0, 1))
    alpha = np.clip(wash * (0.40 + break_ * 0.05) + run * 0.42 + lime * 0.10, 0, 0.82)
    out['decal_leak'] = dict(base=base, alpha=alpha, rough=np.clip(0.72 - run * 0.30, 0.3, 1), ao=np.ones_like(run))

    # The mark of standing water. Rows above the middle of the square are cut away.
    f = Field(3.0, seed=119)
    up = f.m - f.y                                                    # height above the lower edge
    level = 0.92 + f.noise(1, 0.9, 0.05, 1.7) * 0.022
    soft = f.noise(2, 0.20, 0.004, 1.5, (0.8, 1.5))
    grain = f.noise(3, 0.012, 0.003, 0.8)
    drip = f.noise(5, 0.10, 0.006, 1.5, (0.35, 3.2))
    under = level - up + soft * 0.022 + drip * 0.030
    thick = step(0.0, 0.50, under + soft * 0.05)
    film = step(-0.05, 0.12, under + grain * 0.010)
    lines = np.zeros_like(up)
    for o, s in ((0.075, 0.9), (0.135, 0.6), (0.23, 0.4)):
        lines = np.maximum(lines, np.exp(-((level + o - up + soft * 0.004) / 0.006) ** 2) * s * step(-0.9, 0.9, f.noise(int(o * 1000), 0.3, 0.004, 1.2)))
    clump = step(0.4, 2.0, f.noise(4, 0.05, 0.005, 1.2) + thick * 0.8)
    h = thick * 0.0016 + clump * thick * 0.0012 + film * grain * 0.00008 + soft * thick * 0.0006
    alpha = np.clip(film * (0.38 + 0.58 * thick) + clump * film * 0.12 + lines * 0.5, 0, 0.97)
    base = mix(np.array([0.135, 0.135, 0.088]), np.array([0.034, 0.045, 0.024]), np.clip(thick * 0.9 + 0.08 * soft, 0, 1))
    base = mix(base, np.array([0.062, 0.086, 0.032]), clump * (0.25 + thick * 0.35))
    base = scale(base, 1 + grain * 0.05)
    base = mix(base, np.array([0.30, 0.285, 0.235]), np.clip(lines - film, 0, 1) * 0.6)
    rough = np.clip(0.66 - thick * 0.42 + clump * 0.10 + grain * 0.02, 0.18, 0.95)
    ao = f.occlusion(h, 0.01, 1.3)
    half = slice(f.n // 2, None)
    maps = dict(base=base, alpha=alpha, normal=f.normal(h), rough=rough, ao=ao)
    out['decal_algae'] = {k: v[half] for k, v in maps.items()}
    out['decal_marks'] = paint_marks()
    return out
