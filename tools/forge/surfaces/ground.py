"""Wind blown sand and loose stone. The gravel is a pile of real convex stones, seen from above."""
import numpy as np
from lib.field import Field, F, mix, scale, step


def sand():
    f = Field(3.0, seed=97)
    phase, power = f.waves(1, 0.098, 0.16, 0.30)
    t = (phase / (2 * np.pi)) % 1                                   # gentle on the windward side, steep in the lee
    ridge = np.where(t < 0.72, t / 0.72, (1 - t) / 0.28)
    ridge = f.blur(ridge * ridge * (3 - 2 * ridge), 0.0045)
    calm = step(1.0, -0.6, f.noise(2, 1.2, 0.2, 1.8)) * 0.55 + 0.45
    grain = f.noise(3, 0.0045, 0.0029, 0.1)
    h = ridge * power * calm * 0.0072 + f.noise(4, 1.0, 0.15, 2) * 0.0028 + f.noise(5, 0.05, 0.008, 1.3) * 0.00022 + grain * 0.00010
    stones, who = np.zeros_like(h), np.zeros_like(h)
    for x, y, r, a, b in f.scatter(6, 330, 0.0024, 0.013, 2.7):
        f.stamp(stones, [(x, y, r)], lambda u, v, s: np.sqrt(np.clip(1 - ((u * np.cos(a * 3) + v * np.sin(a * 3)) ** 2 + ((v * np.cos(a * 3) - u * np.sin(a * 3)) * (1 + b)) ** 2) / (s * s), 0, 1)) * s * 0.5, 'max')
    drift = f.blur(step(0, 0.001, stones), 0.006) * 0.0012
    solid = step(0.0002, 0.0010, stones)
    h = h + drift + stones
    ao = f.occlusion(h, 0.05, 1.3)
    coarse = np.clip((1 - ridge) * power * calm, 0, 1)
    base = mix(np.array([0.470, 0.368, 0.250]), np.array([0.385, 0.285, 0.183]), np.clip(coarse * 0.62 + f.noise(7, 0.6, 0.02, 1.4) * 0.06, 0, 1))
    base = scale(base, 1 + grain * 0.055 + f.noise(8, 0.004, 0.0029, 0) * 0.03)
    base = mix(base, np.array([0.20, 0.145, 0.10]), step(2.3, 3.0, f.noise(9, 0.0045, 0.0029, 0.1)) * 0.6)
    base = mix(base, scale(np.array([0.34, 0.27, 0.20]) * np.ones((f.n, f.n, 1), F), 1 + f.noise(10, 0.03, 0.004, 1) * 0.25), solid)
    return dict(base=f.even(base, 0.4, 0.5), normal=f.normal(h), ao=ao, rough=np.clip(0.93 - solid * 0.18 + grain * 0.01, 0, 1), height=h)


def gravel():
    f = Field(2.0, seed=101)
    n = f.n
    r = f.rng(1)
    h = f.noise(2, 0.01, 0.002, 0.8) * 0.0009 - 0.004
    tone, kind = np.zeros((n, n), F), np.full((n, n), -1.0, F)
    lay = [(3600, 0.006, 0.011, -0.004, 0.004), (2600, 0.010, 0.019, -0.002, 0.008), (1050, 0.017, 0.030, 0.0, 0.010)]
    for count, small, large, low, high in lay:
        for _ in range(count):
            x, y, s = r.random() * f.m, r.random() * f.m, r.uniform(small, large)
            k = int(s * 1.15 / f.px) + 2
            cx, cy = int(x / f.px), int(y / f.px)
            ix, iy = np.arange(cx - k, cx + k + 1), np.arange(cy - k, cy + k + 1)
            u = (((ix + 0.5) * f.px - x) / s)[None, :]
            v = (((iy + 0.5) * f.px - y) / s)[:, None]
            a = r.random() * np.pi
            u, v = u * np.cos(a) + v * np.sin(a), (v * np.cos(a) - u * np.sin(a)) * r.uniform(1.0, 1.6)
            # A stone is the space under a few random planes. Mixing them with a soft minimum rounds its edges.
            total, sharp = 0, r.uniform(9, 22)
            for j in range(11):
                th = j / 8 * 2 * np.pi + r.uniform(-0.35, 0.35) if j < 8 else r.random() * 6.28
                slope = r.uniform(0.9, 3.2) if j < 8 else r.uniform(0.05, 0.55)
                cut = r.uniform(0.82, 1.0) * slope if j < 8 else r.uniform(0.42, 0.62)
                total = total + np.exp(-sharp * (cut - slope * (u * np.cos(th) + v * np.sin(th))))
            z = (-np.log(total) / sharp * s * r.uniform(0.75, 1.05) + r.uniform(low, high)).astype(F)
            at = np.ix_(iy % n, ix % n)
            old = h[at]
            win = z > old
            h[at] = np.where(win, z, old)
            tone[at] = np.where(win, r.normal(0, 1), tone[at])
            kind[at] = np.where(win, r.random(), kind[at])
    on = (kind >= 0).astype(F)
    grain = f.noise(3, 0.006, 0.0021, 0.6)
    h = h + on * (grain * 0.00012 + f.noise(4, 0.02, 0.004, 1.3) * 0.00025)
    ao = f.occlusion(h, 0.035, 1.0, 10, 8)
    grey, brown, pale, dark = (np.array(c) for c in ([0.255, 0.248, 0.232], [0.245, 0.190, 0.135], [0.41, 0.385, 0.335], [0.115, 0.115, 0.115]))
    base = mix(grey, brown, step(0.40, 0.46, kind))
    base = mix(base, pale, step(0.72, 0.76, kind))
    base = mix(base, dark, step(0.88, 0.91, kind))
    base = scale(base, np.clip(1 + tone * 0.13 + grain * 0.05, 0.4, 1.7))
    vein = step(0.05, 0.0, np.abs(f.noise(5, 0.02, 0.003, 1.4) + tone)) * step(0.6, 0.8, (kind * 7) % 1)
    base = mix(base, np.array([0.47, 0.45, 0.41]), vein * 0.5)
    dust = step(0.75, 0.35, ao)
    base = mix(base, np.array([0.175, 0.150, 0.115]), np.clip(dust * 0.6 + (1 - on), 0, 1))
    return dict(base=f.even(base, 0.25, 0.7), normal=f.normal(h, 0.9), ao=np.clip(ao * 1.08, 0, 1), rough=np.clip(0.82 + dust * 0.1 + grain * 0.02, 0, 1), height=h)


def make():
    return {'sand': sand(), 'gravel': gravel()}
