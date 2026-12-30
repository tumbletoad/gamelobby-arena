"""Thick cast glass, plain and with a wire net inside. Alpha is what covers the view: tint, dust and wire."""
import numpy as np
from lib.field import Field, F, mix, step


def make():
    out = {}
    f = Field(1.0, 1024, seed=103)
    ripple = f.noise(1, 0.3, 0.03, 2.1) * 0.00011 + f.noise(2, 0.02, 0.006, 1.6) * 0.000006
    dust = step(-1.5, 3.2, f.noise(3, 0.15, 0.002, 1.5))
    runs = step(0.8, 3.0, f.noise(4, 0.05, 0.002, 1.2, (0.10, 6)))
    wipe = f.noise(5, 0.02, 0.002, 0.7, (12, 1))
    dirt = np.clip(dust * 0.40 + runs * 0.35, 0, 1)
    bubble = np.zeros_like(dust)
    f.stamp(bubble, f.scatter(6, 90, 0.0008, 0.0028, 2.5), lambda x, y, r, a, b: step(r, r * 0.7, np.hypot(x, y * (1 + a))), 'max')
    tint = np.array([0.105, 0.165, 0.145])
    base = mix(np.full((f.n, f.n, 3), tint, F), np.array([0.36, 0.345, 0.30]), dirt * 0.7)
    alpha = np.clip(0.20 + dirt * 0.22 + bubble * 0.10, 0, 1)
    rough = np.clip(0.06 + dirt * 0.42 + np.clip(wipe, 0, 2) * 0.02, 0.05, 0.8)
    out['glass'] = dict(base=base, alpha=alpha, normal=f.normal(ripple), rough=rough, ao=np.ones_like(dust))
    # A welded net of 20 mm squares, set in while the glass was soft, so it is never quite straight.
    wx, wy = f.noise(7, 0.25, 0.03, 1.8) * 0.0011, f.noise(8, 0.25, 0.03, 1.8) * 0.0011
    p = 0.02
    gx, gy = np.abs((f.x + wx) % p - p / 2), np.abs((f.y + wy) % p - p / 2)
    net = np.maximum(step(0.0009, 0.0003, p / 2 - gx), step(0.0009, 0.0003, p / 2 - gy))
    base2 = mix(base, np.array([0.17, 0.172, 0.168]), net * 0.9)
    bump = ripple + f.blur(net, 0.003) * 0.00003
    out['glass_wired'] = dict(base=base2, alpha=np.clip(alpha + net * 0.7, 0, 1), normal=f.normal(bump), rough=rough, ao=np.ones_like(dust))
    return out
