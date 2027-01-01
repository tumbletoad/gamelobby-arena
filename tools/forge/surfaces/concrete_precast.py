"""Factory made concrete, lightly acid washed: fine sand at the skin, a few pinholes, no joints. For steps, copings and beams."""
import numpy as np
from lib.field import Field, mix, scale, step


def make():
    f = Field(2.0, seed=17)
    sand = f.cells(1, 0.0032)
    grains = step(0.0024, 0.0006, sand[0]) * sand[2]
    show = 0.35 + 0.65 * step(-1.5, 2.0, f.noise(2, 0.4, 0.01, 1.2))
    h = f.noise(3, 0.5, 0.05, 2.2) * 0.00025 + f.noise(4, 0.04, 0.004, 1.3) * 0.00006 + grains * show * 0.00022 + f.noise(5, 0.0035, 0.002, 0.2) * 0.00003
    holes = np.zeros_like(h)
    f.stamp(holes, f.scatter(6, 900, 0.0008, 0.0034, 3.0), lambda x, y, r, a, b: np.sqrt(np.clip(1 - (x * x + y * y) / (r * r), 0, 1)) * r * 0.7, 'max')
    h = h - holes
    ao = f.occlusion(h, 0.012, 1.3)
    cloud = f.noise(7, 0.5, 0.015, 1.4)
    base = mix(np.array([0.50, 0.485, 0.45]), np.array([0.435, 0.427, 0.402]), step(-2.6, 2.6, cloud))
    dark = step(0.86, 0.93, sand[2])
    warm = step(0.10, 0.03, sand[2])
    base = scale(base, 1 + (grains - 0.25) * show * 0.10 - dark * show * step(0.0022, 0.0012, sand[0]) * 0.42)
    base = mix(base, np.array([0.40, 0.31, 0.22]), warm * show * step(0.0022, 0.0012, sand[0]) * 0.5)
    base = scale(base, 1 - step(0, 0.0008, holes) * 0.3 + f.noise(8, 0.012, 0.002, 0.8) * 0.02)
    rough = 0.74 + show * 0.08 - grains * show * 0.12 + cloud * 0.02
    return {'concrete_precast': dict(base=f.even(base), normal=f.normal(h), ao=ao, rough=rough)}
