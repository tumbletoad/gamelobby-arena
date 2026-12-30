"""Hardwood baulks of 250 mm, tarred once, bleached and split by the weather."""
import numpy as np
from lib.field import Field, F, mix, ranked, scale, step


def make():
    f = Field(2.0, seed=71)
    rows, w = 8, 0.25
    row = np.floor(f.y / w).astype(int)
    ay = f.y - row * w
    r = f.rng(1)
    pick = lambda a, b: r.uniform(a, b, rows)[row].astype(F)
    bow = f.noise(2, 0.8, 0.1, 2) * 0.0018
    side = np.minimum(ay, w - ay) + bow + f.noise(3, 0.03, 0.003, 1.2, (3, 1)) * 0.0006
    body = step(0.003, 0.0065, side)
    heart, deep = pick(0.02, 0.22), pick(0.015, 0.07)
    d = deep + f.noise(4, 1.2, 0.15, 2, (3, 1)) * 0.006
    pull = np.zeros_like(d)
    for k in range(rows):
        for _ in range(2):
            kx, ky, kr = r.random() * f.m, r.uniform(0.05, 0.2), r.uniform(0.012, 0.024)
            dx = ((f.x - kx + 1) % 2 - 1) / 2.2
            pull += (row == k) * np.exp(-(dx * dx + (ay - ky) ** 2) / (2 * (kr * 1.3) ** 2)) * r.uniform(0.016, 0.030)
    dist = np.hypot(ay - heart, d) + f.noise(5, 0.15, 0.01, 1.7, (7, 1)) * 0.0012 + pull
    ring = (dist / pick(0.0045, 0.0075)) % 1
    tight = np.hypot(*np.gradient(dist)) / pick(0.0045, 0.0075)          # rings per pixel, too many to draw near a knot
    late = step(0.3, 0.9, ring) * step(1.0, 0.94, ring)
    late = late + (0.36 - late) * step(0.16, 0.36, tight)
    fibre = f.noise(6, 0.02, 0.0013, 0.65, (30, 1))
    # Splits follow the grain and open where the wood dried fastest.
    shake = np.zeros_like(d)
    along = np.arange(f.n) * f.px
    for k in range(rows):
        for _ in range(r.integers(4, 9)):
            long, x0, y0 = r.uniform(0.08, 0.75), r.random() * f.m, k * w + r.uniform(0.03, w - 0.03)
            t = ((along - x0 + 1) % 2 - 1) / (long / 2)
            path = y0 + sum(r.normal(0, 0.0022 / q) * np.sin(2 * np.pi * (q * along / f.m * 2 + r.random())) for q in range(1, 9))
            wide = r.uniform(0.0008, 0.0024) * np.sqrt(np.clip(1 - t * t, 0, 1)) * (1 + 0.35 * np.sin(along * 90 + r.random() * 6))
            shake = np.maximum(shake, step(1.0, 0.25, np.abs(f.y - path[None]) / np.maximum(wide, 1e-6)[None]) * (np.abs(t) < 1) * step(0.0003, 0.0009, wide)[None])
    shake = f.blur(shake, f.px * 0.5)
    worn = ranked(f.noise(9, 0.25, 0.006, 1.5, (12, 1)) + fibre * 0.15)
    h = body * (pick(-0.0015, 0.0015) + late * 0.0005 * (0.5 + worn) + fibre * 0.00013) - (1 - body) * 0.012 - shake * 0.0032
    h = h - np.exp(-side / 0.008) * 0.0018 * body + pull * 0.01
    ao = f.occlusion(h, 0.02, 1.2)
    grey, tar, brown = np.array([0.245, 0.225, 0.195]), np.array([0.050, 0.043, 0.036]), np.array([0.145, 0.105, 0.070])
    age = step(-0.35, 1.05, worn + pick(-0.25, 0.25))
    base = mix(brown, grey, age)
    base = mix(base, tar, step(-0.6, 3.0, f.noise(10, 0.2, 0.004, 1.4, (14, 1)) + pick(-0.8, 0.8)) * 0.75)
    base = scale(base, 1 - late * 0.26 + fibre * 0.075 + pick(-0.12, 0.12))
    base = mix(base, np.array([0.020, 0.017, 0.014]), np.clip(shake * 0.8 + (1 - body) * 0.9, 0, 1))
    base = mix(base, np.array([0.085, 0.05, 0.032]), step(0.02, 0.05, pull) * 0.55)
    base = scale(base, 1 - step(0.97, 0.7, ao) * 0.3)
    rough = 0.78 + age * 0.1 - late * 0.05 + fibre * 0.015
    return {'timber': dict(base=f.even(base, 0.3, 0.4), normal=f.normal(h), ao=ao, rough=np.clip(rough, 0.55, 0.97))}
