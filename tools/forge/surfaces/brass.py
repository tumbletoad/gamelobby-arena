"""Brass: turned and brushed, and brass that hands have polished for years."""
import numpy as np
from lib.field import Field, F, mix, scale, step
from steel import scratches


def make():
    f = Field(1.0, 1024, seed=53)
    brush = f.noise(1, 0.02, 0.002, 0.45, (40, 1))
    tarnish = f.noise(2, 0.12, 0.004, 1.1, (5, 1)) + brush * 0.35
    line = scratches(f, 4, 500, 0.12)
    h = brush * 0.0000035 + f.noise(5, 0.25, 0.03, 2) * 0.00003 - line * 0.000008
    clean, brown = np.array([0.72, 0.535, 0.275]), np.array([0.36, 0.225, 0.105])
    t = step(-2.5, 3.5, tarnish)
    base = scale(mix(clean, brown, t * 0.42), 1 + brush * 0.035)
    rough = f.flat(0.33 + brush * 0.035 + t * 0.09, 0.08)
    out = {'brass_brushed': dict(base=f.even(base, 0.08, 0.9), normal=f.normal(h, 1.5), rough=np.clip(rough, 0.2, 0.7), metal=np.full_like(h, 1), ao=np.ones_like(h))}

    # Polish leaves a sheen with fine lines in every direction. Only pits and a few finger marks stay dull.
    g = Field(1.0, 1024, seed=59)
    pits = np.zeros((g.n, g.n), F)
    g.stamp(pits, g.scatter(2, 420, 0.0012, 0.004, 2.8), lambda x, y, r, a, b: np.exp(-4 * (x * x + y * y) / (r * r)), 'max')
    line = scratches(g, 3, 2600, 0.09)
    cloud = g.noise(4, 0.10, 0.003, 1.3)
    h = g.noise(1, 0.3, 0.06, 2.4) * 0.00006 - pits * 0.00008 - line * 0.000006
    dull = step(-1.0, 3.6, cloud)
    base = mix(np.array([0.77, 0.580, 0.300]), np.array([0.50, 0.335, 0.160]), dull * 0.38)
    base = mix(base, np.array([0.14, 0.095, 0.050]), pits * 0.6)
    rough = 0.17 + dull * 0.10 + pits * 0.25 + line * 0.05
    out['brass_polished'] = dict(base=g.even(base, 0.08, 0.9), normal=g.normal(h), rough=np.clip(g.flat(rough, 0.08), 0.13, 0.8), metal=np.clip(1 - pits * 0.35, 0, 1), ao=np.ones_like(h))
    return out
