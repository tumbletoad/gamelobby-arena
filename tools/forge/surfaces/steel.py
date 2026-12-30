"""Three states of steel: hot dip zinc with its crystals, dark plate with mill scale and years of boots, and tread plate."""
import numpy as np
from lib.field import Field, F, mix, ranked, scale, step


def scratches(f, salt, count, long, depth=1.0):
    """Fine lines, most of them short and shallow."""
    r = f.rng(salt)
    out = np.zeros((f.n, f.n), F)
    for _ in range(count):
        x, y, a = r.random() * f.m, r.random() * f.m, r.random() * np.pi
        size = long * r.random() ** 2.5 + 0.01
        n = int(size / f.px * 1.2) + 2
        t = np.linspace(-0.5, 0.5, n)
        bend = r.normal(0, 0.12)
        px = ((x + (np.cos(a) * t - np.sin(a) * bend * t * t) * size) / f.px).astype(int) % f.n
        py = ((y + (np.sin(a) * t + np.cos(a) * bend * t * t) * size) / f.px).astype(int) % f.n
        out[py, px] = np.maximum(out[py, px], (r.uniform(0.2, 1) * (1 - np.abs(t) * 1.6).clip(0.1, 1)).astype(F))
    return f.blur(out, f.px * 0.55) * 1.8 * depth


def galvanised():
    f = Field(2.0, seed=41)
    wx, wy = f.noise(1, 0.02, 0.003, 1.3) * 0.0016, f.noise(2, 0.02, 0.003, 1.3) * 0.0016
    c1, c2, v, (ox, oy) = f.cells(3, 0.024, 1.0)
    v = f.warp(v, wx, wy)
    turn = v * 6.28
    feather = np.sin((ox * np.cos(turn) + oy * np.sin(turn)) / 0.0011 + f.noise(4, 0.02, 0.003, 1) * 0.8)
    lap = f.noise(5, 0.6, 0.06, 2.0)
    h = (v - 0.5) * 0.000010 + feather * 0.0000012 + lap * 0.00016 + f.noise(6, 0.03, 0.004, 1.3) * 0.000012
    runs = f.run(step(2.0, 2.6, f.noise(7, 0.15, 0.01, 1.0)), 0.05) * 0.00012
    h = h + f.blur(runs, 0.0018, 0.003)
    old = step(-1.6, 2.2, f.noise(8, 0.6, 0.01, 1.5, (0.7, 1.6)))
    bloom = step(1.7, 3.6, f.noise(9, 0.4, 0.006, 1.3) + f.noise(10, 0.05, 0.003, 1.0, (0.4, 2)) * 0.5) * 0.7
    line = scratches(f, 11, 420, 0.22)
    base = scale(np.array([0.52, 0.535, 0.545]) * np.ones((f.n, f.n, 1), F), 1 + (v - 0.5) * 0.30 * (1 - old * 0.45) + feather * 0.022)
    base = mix(base, np.array([0.385, 0.395, 0.40]), old * 0.6)
    base = mix(base, np.array([0.60, 0.60, 0.585]), bloom * 0.55)
    base = mix(base, np.array([0.33, 0.31, 0.275]), step(1.0, 2.6, f.noise(12, 0.5, 0.01, 1.2, (0.4, 2))) * 0.35)
    rough = 0.36 + (v - 0.5) * 0.15 + old * 0.17 + bloom * 0.25 - line * 0.05 + f.noise(13, 0.2, 0.01, 1.2) * 0.02
    metal = np.clip(1 - bloom * 0.75 - old * 0.08, 0, 1)
    return dict(base=f.even(base, 0.25, 0.5), normal=f.normal(h - line * 0.00001, 1.0), ao=np.ones_like(h), rough=np.clip(rough, 0.25, 0.9), metal=metal)


def wear(f, salt):
    """Scale, rust and polish shared by the dark plates."""
    roll = f.noise(salt + 5, 0.06, 0.003, 0.8, (22, 1))               # the rolls left streaks along the plate
    scale_ = f.noise(salt, 0.6, 0.02, 1.7, (2, 1)) * 0.6 + roll * 0.55
    lost = step(2.05, 2.5, f.noise(salt + 1, 0.10, 0.0025, 1.15, (2.5, 1)) + f.noise(salt + 6, 0.5, 0.1, 1.6) * 0.45)
    rust = step(1.7, 3.0, f.noise(salt + 2, 0.16, 0.002, 1.05) + f.noise(salt + 7, 0.7, 0.1, 1.6) * 0.6)
    line = scratches(f, salt + 3, 1500, 0.35)
    deep = scratches(f, salt + 4, 110, 0.5)
    return scale_, lost, rust, line, deep


def dark():
    f = Field(2.0, seed=43)
    s, lost, rust, line, deep = wear(f, 1)
    h = f.noise(10, 0.7, 0.08, 2.2) * 0.00035 + f.noise(11, 0.03, 0.003, 1.2) * 0.000022 - lost * 0.00004 + rust * f.noise(12, 0.006, 0.0018, 0.8) * 0.00005 - deep * 0.00007 - line * 0.00001
    dents = np.zeros_like(h)
    f.stamp(dents, f.scatter(13, 34, 0.008, 0.03, 2.0), lambda x, y, r, a, b: np.exp(-3 * (x * x + (y * (1 + a)) ** 2) / (r * r)) * r * 0.022, 'max')
    h = h - dents
    base = mix(np.array([0.112, 0.117, 0.124]), np.array([0.152, 0.154, 0.156]), step(-2.2, 2.2, s))
    base = mix(base, np.array([0.265, 0.262, 0.255]), np.clip(lost * 0.55, 0, 1))
    base = mix(base, np.array([0.40, 0.395, 0.385]), np.clip(line * 0.45 + deep * 0.8, 0, 1))
    r_tone = mix(np.array([0.062, 0.032, 0.020]), np.array([0.140, 0.068, 0.034]), step(-1.3, 1.5, f.noise(14, 0.04, 0.002, 1.1)))
    base = mix(base, r_tone, rust * 0.7)
    metal = np.clip(0.92 - rust * 0.85, 0, 1)
    rough = 0.44 + s * 0.035 - lost * 0.05 + rust * 0.38 - np.clip(line + deep, 0, 1) * 0.08 + f.noise(15, 0.3, 0.01, 1.2) * 0.03
    return dict(base=f.even(base, 0.25, 0.5), normal=f.normal(h, 1.15), ao=f.occlusion(h, 0.01, 1.5), rough=np.clip(rough, 0.28, 0.95), metal=metal)


def tread():
    f = Field(1.0, seed=47)
    # Lens shaped bars, alternating by a quarter turn, on a 25 mm grid.
    p = 0.025
    ix, iy = np.floor(f.x / p), np.floor(f.y / p)
    dx, dy = f.x - (ix + 0.5) * p, f.y - (iy + 0.5) * p
    odd = ((ix + iy) % 2).astype(F)
    u = (dx + dy) / np.sqrt(2) * (1 - odd) + (dx - dy) / np.sqrt(2) * odd
    w = (dx - dy) / np.sqrt(2) * (1 - odd) + (dx + dy) / np.sqrt(2) * odd
    lens = 0.0042 * (1 - (u / 0.0128) ** 2) - np.abs(w)
    bar = step(-0.0004, 0.0013, lens) * step(0.0132, 0.0118, np.abs(u))
    s, lost, rust, line, deep = wear(f, 20)
    walked = step(-2.4, 0.9, f.noise(30, 0.08, 0.01, 1.4))
    h = bar * 0.0015 + f.noise(31, 0.03, 0.003, 1.2) * 0.000035 - deep * 0.00004 * bar + rust * (1 - bar) * f.noise(32, 0.006, 0.0014, 0.8) * 0.00005
    ao = f.occlusion(h, 0.008, 1.5)
    dirt = np.clip(step(0.99, 0.80, ao) * 1.1 + step(0.0, 3.0, f.noise(33, 0.06, 0.004, 1.2)) * 0.5, 0, 1) * (1 - bar)
    base = mix(np.array([0.115, 0.118, 0.122]), np.array([0.180, 0.180, 0.178]), step(-1.5, 1.8, s))
    shine = bar * walked * step(0.3, 0.9, lens / 0.0042 + 0.4)
    base = mix(base, np.array([0.46, 0.455, 0.44]), np.clip(shine * 0.8 + line * 0.25, 0, 1))
    base = mix(base, np.array([0.095, 0.060, 0.038]), np.clip(rust * 0.7 * (1 - shine) + dirt * 0.35, 0, 1))
    base = mix(base, np.array([0.105, 0.092, 0.075]), dirt * 0.45)
    metal = f.flat(np.clip(0.95 - rust * 0.8 * (1 - shine) - dirt * 0.65, 0, 1), 0.06).clip(0, 1)
    rough = f.flat(0.50 + s * 0.03 - shine * 0.21 + rust * 0.3 * (1 - shine) + dirt * 0.3, 0.06)
    return dict(base=f.even(base, 0.05, 1.0), normal=f.normal(h), ao=ao, rough=np.clip(rough, 0.25, 0.95), metal=metal)


def make():
    return {'steel_galvanised': galvanised(), 'steel_dark': dark(), 'steel_tread': tread()}
