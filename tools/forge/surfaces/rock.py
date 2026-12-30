"""The plateau itself: sandstone in beds, as wind and frost left it. Hard beds stand out, soft ones are hollowed,
and upright joints cut through several beds at a time."""
import numpy as np
from lib.field import Field, F, mix, ranked, scale, step


def make():
    f = Field(6.0, seed=167)
    r = f.rng(1)
    # Beds of uneven thickness that wrap over the height of the sheet, gently folded.
    count = 8
    thick = r.uniform(0.45, 1.9, count)
    edges = np.concatenate([[0], np.cumsum(thick / thick.sum())]) * f.m
    fold = f.noise(2, 3.0, 0.5, 2.4, (2.5, 1)) * 0.05 + f.noise(3, 0.5, 0.08, 1.9, (2.5, 1)) * 0.008
    y = (f.y + fold) % f.m
    bed = np.clip(np.searchsorted(edges, y.ravel(), side='right') - 1, 0, count - 1).reshape(y.shape)
    low, high = edges[bed].astype(F), edges[bed + 1].astype(F)
    inside = np.minimum(y - low, high - y).astype(F)
    hard = r.uniform(0, 1, count)[bed].astype(F)
    # Joints: each bed breaks at its own places, some breaks run on through the next one.
    crack = np.full_like(y, 9.0)
    wander = f.noise(4, 1.1, 0.08, 2.1) * 0.022
    for b in range(count):
        here = bed == b
        n = r.integers(1, 4)
        for x in r.random(n) * f.m:
            off = (f.x - x + wander + f.m / 2) % f.m - f.m / 2
            crack = np.where(here, np.minimum(crack, np.abs(off + (y - low) * r.normal(0, 0.09))), crack)
    for x in r.random(1) * f.m:
        off = (f.x - x + wander * 1.6 + f.m / 2) % f.m - f.m / 2
        crack = np.minimum(crack, np.abs(off))
    block = f.noise(5, 1.5, 0.25, 1.9, (1.8, 1))
    face = f.noise(6, 0.6, 0.05, 1.9, (2.2, 1))
    fine = f.noise(7, 0.10, 0.006, 1.2, (3, 1))
    grain = f.noise(8, 0.014, 0.006, 0.5)
    layers = f.sample(f.noise(9, 0.30, 0.012, 1.1, (0.0001, 1)), np.full_like(y, 0.5), y + f.noise(10, 0.8, 0.05, 1.8) * 0.02)
    pits = np.zeros_like(y)
    f.stamp(pits, f.scatter(11, 130, 0.012, 0.09, 2.3, step(0.45, 0.95, ranked(f.noise(12, 1.2, 0.1, 1.5, (2, 1))))),
            lambda x, q, s, a, b: np.sqrt(np.clip(1 - ((x * (1.0 + a * 0.3)) ** 2 + (q * (1.5 + b)) ** 2) / (s * s), 0, 1)) * s * 0.35, 'max')
    # Beds and joints open and close along their way. Where they are closed the rock runs on.
    open_, broken = step(-0.9, 0.9, f.noise(17, 0.9, 0.06, 1.7, (2.2, 1))), step(-0.2, 1.1, f.noise(18, 0.7, 0.05, 1.7, (1, 2)))
    seam = np.exp(-(inside / (0.016 + 0.035 * open_)) ** 1.4) * (0.25 + 0.75 * open_)
    split = (np.exp(-(crack / (0.004 + 0.010 * broken)) ** 1.3) * 0.045 + np.exp(-(crack / 0.05) ** 1.2) * 0.022) * (0.12 + 0.88 * broken)
    h = (hard - 0.5) * 0.085 + block * 0.026 + face * 0.0065 * (1.3 - hard * 0.5) + fine * 0.0012 + layers * 0.0035 + grain * 0.0005
    h = h - seam * (0.050 + 0.02 * (1 - hard)) - split - pits * (1.25 - hard)
    ao = f.occlusion(h, 0.22, 1.15, 10, 9)
    near = f.occlusion(h, 0.03, 1.1)

    warm = r.normal(0, 1, count)[bed].astype(F)
    base = mix(np.array([0.455, 0.330, 0.212]), np.array([0.335, 0.215, 0.130]), step(-1.6, 1.8, warm * 0.8 + layers * 0.5 + f.noise(13, 0.8, 0.05, 1.6) * 0.5))
    base = mix(base, np.array([0.560, 0.455, 0.325]), step(0.6, 1.9, layers - warm * 0.4) * 0.5)
    base = scale(base, 1 + grain * 0.03 + fine * 0.03 + face * 0.03)
    # Desert varnish runs down from the seams. Dust lies on every small ledge.
    streak = f.run(step(0.35, 1.0, seam) * step(0.2, 1.8, f.noise(14, 0.5, 0.01, 1.2)), 0.9, f.noise(15, 0.3, 0.02, 1.4) * 0.25)
    base = mix(base, base * np.array([0.52, 0.43, 0.38], F), np.clip(streak * step(-0.6, 1.6, f.noise(16, 0.10, 0.008, 1.1, (0.25, 4))), 0, 1) * 0.75)
    gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / (2 * f.px)
    ledge = step(0.25, 1.4, -gy)
    base = mix(base, np.array([0.545, 0.430, 0.290]), ledge * 0.35)
    base = mix(base, np.array([0.120, 0.075, 0.045]), np.clip(step(0.9, 0.35, near) * 0.45 + step(0.8, 0.3, ao) * 0.3, 0, 1))
    rough = np.clip(0.90 + grain * 0.02 - streak * 0.10, 0.6, 1)
    return {'rock_strata': dict(base=f.even(base, 1.2, 0.5), normal=f.normal(h), ao=ao, rough=rough, height=h)}
