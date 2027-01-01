"""What concentrated sunlight leaves on a floor: a line of stone that melted to dark glass, with blisters and shrinkage cracks,
a crust of pale ash beside it, and scorched stone that fades out. Four metres long and one metre wide. It repeats sideways."""
import numpy as np
from lib.field import Field, F, mix, scale, step


def make():
    f = Field(4.0, seed=181)
    up = f.y - 0.5                                                    # metres from the middle of the line, only the first metre is kept
    drift = f.noise(1, 1.6, 0.25, 1.8, (1, 0.0001)) * 0.012
    ragged = f.noise(2, 0.16, 0.008, 1.35)
    fine = f.noise(3, 0.03, 0.004, 1.0)
    off = np.abs(up + drift)
    # The beam stood still for a breath here and there, so the glass is wider in places.
    width = 0.135 + f.sample(f.noise(4, 1.0, 0.2, 1.6, (1, 0.0001)), f.x, np.full_like(f.x, 0.5)) * 0.016
    edge = off - width + ragged * 0.014 + fine * 0.004
    glass = step(0.006, -0.010, edge)
    c1, c2, tone, _ = f.cells(5, 0.085)
    s1, s2, _, _ = f.cells(6, 0.022)
    crack = np.maximum(step(0.0045, 0.0008, c2 - c1), step(0.0016, 0.0003, s2 - s1) * 0.5) * glass
    blister = np.zeros_like(off)
    f.stamp(blister, f.scatter(7, 700, 0.002, 0.014, 2.1), lambda x, y, s, a, b: np.sqrt(np.clip(1 - (x * x + y * y) / (s * s), 0, 1)) * s * 0.35, 'max')
    burst = np.zeros_like(off)
    f.stamp(burst, f.scatter(8, 240, 0.002, 0.009, 2.1), lambda x, y, s, a, b: step(1.0, 0.7, np.hypot(x, y) / s), 'max')
    crust = np.exp(-((edge - 0.018) / (0.020 + 0.006 * np.clip(ragged, -1, 2))) ** 2) * step(-1.0, 0.9, f.noise(9, 0.06, 0.004, 1.1))
    scorch = np.clip(1 - (edge - 0.0) / (0.20 + ragged * 0.045), 0, 1) ** 1.7
    spit = step(2.05, 2.7, f.noise(10, 0.018, 0.004, 0.8)) * np.clip(1 - edge / 0.24, 0, 1)
    h = glass * (-0.0035 + f.noise(11, 0.10, 0.012, 1.7) * 0.0009 + blister * 0.55 - burst * 0.0016 - crack * 0.0022 + (tone - 0.5) * 0.0011)
    h = h + crust * (0.0016 + fine * 0.0006) + (1 - glass) * scorch * fine * 0.00035

    dark = mix(np.array([0.030, 0.021, 0.015]), np.array([0.082, 0.047, 0.026]), step(-0.6, 1.8, f.noise(12, 0.12, 0.006, 1.2) + (tone - 0.5) * 1.2))
    dark = mix(dark, np.array([0.150, 0.082, 0.038]), step(0.045, 0.0, -edge) * 0.65)
    burnt = mix(np.array([0.255, 0.150, 0.080]), np.array([0.105, 0.056, 0.030]), scorch)
    base = mix(burnt, dark, glass)
    base = mix(base, np.array([0.47, 0.405, 0.315]), np.clip(crust * 0.62, 0, 1))
    base = mix(base, np.array([0.012, 0.009, 0.007]), np.clip(crack * 0.8 + burst * glass * 0.5 + spit * 0.5, 0, 1))
    base = scale(base, 1 + fine * 0.05)
    alpha = np.maximum.reduce([glass * 0.985, scorch * (0.80 + fine * 0.05), crust * 0.85, spit * 0.7])
    alpha = alpha * step(0.5, 0.40, np.abs(up))
    rough = mix(np.full_like(off, 0.88), 0.20 + blister * 8 + np.clip(ragged, 0, 2) * 0.05, glass)
    rough = np.clip(rough + crack * 0.4 + crust * 0.3, 0.14, 1)
    ao = 1 - np.clip(crack * 0.5 + burst * glass * 0.35, 0, 0.7)
    keep = slice(0, f.n // 4)
    maps = dict(base=base, alpha=np.clip(alpha, 0, 1), normal=f.normal(h), rough=rough, ao=ao)
    return {'decal_burn': {k: v[keep] for k, v in maps.items()}}
