"""Rubber floors: round studs, and ribbed matting that holds grit between its ribs."""
import numpy as np
from lib.field import Field, F, mix, scale, step


def finish(f, h, top, seed_dust):
    ao = f.occlusion(h, 0.008, 1.3)
    scuff = step(0.6, 1.7, f.noise(5, 0.06, 0.0016, 1.0, (3, 1)) + f.noise(6, 0.3, 0.05, 1.4) * 0.6)
    dust = np.clip((1 - top) * step(-0.8, 1.6, f.noise(7, 0.25, 0.003, 1.1)) + step(0.97, 0.75, ao) * 0.5, 0, 1)
    grit = step(1.9, 2.6, f.noise(8, 0.006, 0.0018, 0.3)) * (1 - top)
    base = scale(np.array([0.040, 0.041, 0.042]) * np.ones((f.n, f.n, 1), F), 1 + f.noise(9, 0.3, 0.004, 1.2) * 0.08)
    base = mix(base, np.array([0.098, 0.097, 0.094]), top * scuff * 0.55)
    base = mix(base, np.array(seed_dust), dust * 0.5)
    base = mix(base, np.array([0.30, 0.285, 0.25]), grit * 0.6)
    rough = 0.62 + dust * 0.28 + scuff * top * 0.12 - top * 0.10 + f.noise(10, 0.2, 0.004, 1.2) * 0.03
    return dict(base=f.even(base, 0.15, 0.5), normal=f.normal(h), ao=ao, rough=np.clip(rough, 0.35, 0.98))


def make():
    f = Field(1.0, 1024, seed=61)
    p = 0.05
    row = np.floor(f.y / (p / 2)).astype(int)
    sx = f.x + (row % 2) * p / 2
    d = np.hypot(sx - (np.floor(sx / p) + 0.5) * p, f.y - (row + 0.5) * p / 2)
    worn = f.noise(1, 0.4, 0.05, 1.6)
    top = step(0.0098, 0.0082, d)
    h = top * (0.0021 + worn * 0.00018) + f.noise(2, 0.01, 0.002, 0.9) * 0.000025
    out = {'rubber_stud': finish(f, h, top, [0.150, 0.138, 0.118])}
    g = Field(1.0, 1024, seed=67)
    q = 1 / 80
    t = np.abs((g.y / q) % 1 - 0.5) * 2
    cuts = step(0.0010, 0.0004, np.abs((g.x + (np.floor(g.y / q) % 2) * 0.05) % 0.1 - 0.05))
    top = step(0.66, 0.50, t + g.noise(1, 0.05, 0.005, 1.5) * 0.03) * (1 - cuts)
    h = top * (0.0026 + g.noise(2, 0.3, 0.03, 1.6) * 0.00016) + g.noise(3, 0.008, 0.002, 0.9) * 0.00003
    out['rubber_ribbed'] = finish(g, h, top, [0.175, 0.158, 0.130])
    return out
