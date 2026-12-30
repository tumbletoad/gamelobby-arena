"""Simulated smoke for the sprite sheet: dust off a wall, a jet of air and smoke that is left behind.

A small gas simulation moves a map that remembers where each point came from. The density is read through that map
from a fine cloud, so it keeps thin threads that a simulation of this size would smear out.
Every picture stores how the cloud takes light: red and green the direction, blue the openness, alpha the density.

    node tools/forge/blender.mjs --light tools/forge/effects/smoke.py <out folder> [grid] [fine grid]
"""
import sys, os, time
import numpy as np
from lib import image

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
out = args[0]
N = int(args[1]) if len(args) > 1 else 72
M = int(args[2]) if len(args) > 2 else 160
CELL = 256
os.makedirs(out, exist_ok=True)
F = np.float32

axis = (np.arange(N, dtype=F) + 0.5) / N * 2 - 1
X, Y, Z = np.meshgrid(axis, axis, axis, indexing='ij')
k = np.fft.fftfreq(N, 1 / N).astype(F)
kz = np.fft.rfftfreq(N, 1 / N).astype(F)
KX, KY, KZ = np.meshgrid(k, k, kz, indexing='ij')
K2 = KX * KX + KY * KY + KZ * KZ
K2[0, 0, 0] = 1
border = np.clip((1 - np.maximum(np.maximum(abs(X), abs(Y)), abs(Z))) * 6, 0, 1)


def project(v):
    """Takes out everything that would compress the gas."""
    f = [np.fft.rfftn(c) for c in v]
    d = (KX * f[0] + KY * f[1] + KZ * f[2]) / K2
    return [np.fft.irfftn(f[i] - (KX, KY, KZ)[i] * d, s=(N, N, N), axes=(0, 1, 2)).astype(F) for i in range(3)]


def sample(field, x, y, z, wrap):
    """Linear lookup at positions in grid cells."""
    n = field.shape[0]
    x0, y0, z0 = np.floor(x), np.floor(y), np.floor(z)
    fx, fy, fz = (x - x0).astype(F), (y - y0).astype(F), (z - z0).astype(F)
    fit = (lambda i: i % n) if wrap else (lambda i: np.clip(i, 0, n - 1))
    i0, j0, k0 = x0.astype(np.int32), y0.astype(np.int32), z0.astype(np.int32)
    i1, j1, k1 = fit(i0 + 1), fit(j0 + 1), fit(k0 + 1)
    i0, j0, k0 = fit(i0), fit(j0), fit(k0)
    flat, result = field.ravel(), 0
    for i, wx in ((i0, 1 - fx), (i1, fx)):
        for j, wy in ((j0, 1 - fy), (j1, fy)):
            row = (i * n + j) * n
            result = result + wx * wy * (flat[row + k0] * (1 - fz) + flat[row + k1] * fz)
    return result.astype(F)


def noise(seed, n, low, high, power):
    """A cloud of random waves with periods between two sizes, zero mean, unit spread."""
    r = np.random.default_rng(seed)
    f = np.fft.rfftn(r.standard_normal((n, n, n)).astype(F))
    a, b = np.fft.fftfreq(n, 1 / n), np.fft.rfftfreq(n, 1 / n)
    size = np.sqrt(a[:, None, None] ** 2 + a[None, :, None] ** 2 + b[None, None, :] ** 2)
    size[0, 0, 0] = 1
    f *= (size ** -power) * (size >= low) * (size <= high)
    v = np.fft.irfftn(f, s=(n, n, n), axes=(0, 1, 2)).astype(F)
    return v / v.std()


def swirl(seed, low, high, power):
    v = project([noise(seed + i, N, low, high, power) for i in range(3)])
    s = np.sqrt(sum(c.var() for c in v))
    return [c / s for c in v]


def refine(field):
    """From the grid of the simulation to the fine one."""
    at = (np.arange(M) + 0.5) / M * N - 0.5
    low = np.clip(np.floor(at).astype(int), 0, N - 2)
    f = np.clip(at - low, 0, 1).astype(F)
    f = f * f * (3 - 2 * f) * 0.35 + f * 0.65
    for ax in range(3):
        shape = [1, 1, 1]
        shape[ax] = M
        w = f.reshape(shape)
        field = np.take(field, low, ax) * (1 - w) + np.take(field, low + 1, ax) * w
    return field.astype(F)


def picture(density, thick):
    """Looks along Z. X is right and Y is up."""
    step = 2 / M
    a = density * thick * step
    through = np.cumsum(a[:, :, ::-1], 2)[:, :, ::-1]
    weight = np.exp(-(through - a)) * (1 - np.exp(-a))
    alpha = weight.sum(2)
    full = np.maximum(alpha, 1e-4)
    def lit(ax, back):
        # Light scatters on inside a cloud, so shadows are softer than plain absorption.
        c = np.cumsum(a if back else np.flip(a, ax), ax)
        c = c if back else np.flip(c, ax)
        return (weight * (0.72 * np.exp(-0.75 * c) + 0.28 * np.exp(-0.16 * c))).sum(2) / full
    left, right, low, high, front = lit(0, True), lit(0, False), lit(1, True), lit(1, False), lit(2, False)
    open_ = (left + right + low + high + front * 2) / 6
    view = lambda m: m.T[::-1]
    channels = [0.5 + 0.5 * (right - left), 0.5 + 0.5 * (high - low), open_, alpha]
    return np.stack([view(np.clip(c, 0, 1)) for c in channels], 2)


def resize(m, size):
    """Smooth enlargement without a halo."""
    n = m.shape[0]
    at = (np.arange(size) + 0.5) / size * n - 0.5
    for ax in (0, 1):
        low = np.floor(at).astype(int)
        f = (at - low).astype(F)
        w = [(1 - f) ** 3 / 6, (3 * f ** 3 - 6 * f ** 2 + 4) / 6, (-3 * f ** 3 + 3 * f ** 2 + 3 * f + 1) / 6, f ** 3 / 6]
        shape = (-1, 1, 1) if ax == 0 else (1, -1, 1)
        m = sum(np.take(m, np.clip(low + i - 1, 0, n - 1), ax) * w[i].reshape(shape) for i in range(4))
    return m


fine = noise(5, 128, 2, 60, 1.55)
broad = noise(9, 128, 1, 6, 1.0)


def run(name, frames, begin, push, cloud, pace, thick, substeps=2, swell=None):
    """`begin` gives the first motion, `push` adds to it, `cloud` is the density at the start, read at positions of the past."""
    start = time.time()
    v = project([c * border for c in begin()])
    past = [X.copy(), Y.copy(), Z.copy()]
    index = [(c + 1) / 2 * N - 0.5 for c in (X, Y, Z)]
    pictures = []
    for frame in range(frames):
        t = frame / (frames - 1)
        # Pictures lie close together at the start, where everything happens.
        dt = pace(t) / substeps
        # Hot or dense gas gets larger. The solver only knows gas that keeps its volume, so growth is added to the way back.
        grow = swell(t) if swell else (0, 0, 0)
        for _ in range(substeps):
            half = [index[i] - v[i] * dt * N / 4 for i in range(3)]
            mid = [sample(c, *half, False) for c in v]
            at = [index[i] - mid[i] * dt * N / 2 for i in range(3)]
            v = [sample(c, *at, False) for c in v]
            at = [at[i] - (X, Y, Z)[i] * grow[i] * dt * N / 2 for i in range(3)]
            past = [sample(c, *at, False) for c in past]
            push(v, t, dt, past)
            v = project([c * border for c in v])
        p = [refine(c) for c in past]
        density = cloud(p, t)
        del p
        pictures.append(picture(density, thick(t)))
        print(name, frame, round(time.time() - start), 's', round(float(pictures[-1][:, :, 3].max()), 2), flush=True)
    for i, m in enumerate(pictures):
        big = np.clip(resize(m, CELL), 0, 1)
        # Nothing may touch the border of its cell.
        r = np.maximum(abs(np.linspace(-1, 1, CELL))[:, None], abs(np.linspace(-1, 1, CELL))[None])
        big[:, :, 3] *= np.clip((0.99 - r) * 14, 0, 1)
        image.write(os.path.join(out, f'{name}_{i:02d}.png'), big)


def rough(p, scale, seed_shift=0.0):
    n = fine.shape[0]
    at = [((c + seed_shift) * scale * n / 2) for c in p]
    return sample(fine, *at, True)


def body(p, centre, radius, lumps, scale, edge):
    """A lumpy ball around a point of the past."""
    r = np.sqrt((p[0] - centre[0]) ** 2 + (p[1] - centre[1]) ** 2 + (p[2] - centre[2]) ** 2)
    return np.clip((radius - r) / edge + lumps * rough(p, scale), 0, 1)


def ease(first, last):
    return lambda t: first + (last - first) * t ** 0.7


def burst():
    r = np.sqrt(X * X + Y * Y + Z * Z) + 1e-3
    rng = np.random.default_rng(8)
    ways = rng.normal(size=(84, 3))
    ways /= np.linalg.norm(ways, axis=1)[:, None]
    s, small = swirl(20, 3, 10, 0.5), swirl(26, 7, 20, 0.6)
    # Many short jets of uneven strength. Each rolls up at its head, which gives the cauliflower of real dust.
    force = np.zeros_like(X)
    for w in ways:
        c = (X * w[0] + Y * w[1] + Z * w[2]) / r
        force += np.exp((c - 1) * 58) * rng.uniform(0.45, 1.35) ** 2
    shape = np.exp(-((r - 0.32) / 0.2) ** 2)
    def begin():
        return [c / r * force * shape * 2.7 + (q * 0.55 + w * 0.3) * np.exp(-(r / 0.5) ** 2) for c, q, w in zip((X, Y, Z), s, small)]
    def push(v, t, dt, past):
        blow = max(0, 1 - t * 3)
        for i, c in enumerate((X, Y, Z)):
            v[i] += c / r * force * shape * dt * 10 * blow
            v[i] *= 1 - 0.8 * dt
    def cloud(p, t):
        d = body(p, (0, 0, 0), 0.36, 0.5, 0.7, 0.12)
        return d * (1 - 0.6 * t)
    run('burst', 32, begin, push, cloud, ease(0.03, 0.055), lambda t: 15 - 8 * t, swell=lambda t: (0.62 * (1 - t) ** 1.5,) * 3)


def jet():
    s, small = swirl(40, 3, 10, 0.5), swirl(46, 8, 20, 0.6)
    r = np.sqrt(X * X + Z * Z)
    mouth = np.exp(-(r / 0.12) ** 2) * np.exp(-((Y + 0.7) / 0.18) ** 2)
    def begin():
        return [q * 0.5 * np.exp(-(r / 0.35) ** 2) for q in s]
    def push(v, t, dt, past):
        blow = max(0, 1 - t * 1.5)
        inside = np.exp(-(r / (0.16 + 0.22 * np.clip(Y + 0.8, 0, 2))) ** 2) * np.clip((Y + 0.85) * 4, 0, 1)
        v[1] += mouth * dt * 80 * blow
        for i in range(3):
            v[i] += (s[i] * 9 + small[i] * 7) * inside * dt * (0.3 + 0.7 * blow)
            v[i] *= 1 - 0.9 * dt
    # The foot is soft, because it has no floor to stand on.
    line = (np.arange(M, dtype=F) + 0.5) / M * 2 - 1
    Y0 = line[None, :, None]
    def cloud(p, t):
        q = np.sqrt(p[0] ** 2 + p[2] ** 2)
        d = np.clip((0.15 - q) / 0.05 + 0.6 * rough(p, 0.8), 0, 1) * np.clip((-0.5 - p[1]) / 0.08 + 0.5 * rough(p, 0.6, 3), 0, 1) * np.clip((Y0 + 0.86) * 5, 0, 1)
        return d * (1 - 0.45 * t)
    def swell(t):
        return (0.85 * (1 - 0.6 * t), 0, 0.85 * (1 - 0.6 * t))
    run('jet', 24, begin, push, cloud, ease(0.04, 0.05), lambda t: 17 - 8 * t, swell=swell)


def curl():
    s, small = swirl(60, 2, 7, 0.6), swirl(66, 6, 16, 0.6)
    def begin():
        ring = np.sqrt(X * X + Z * Z) - 0.32
        core = np.exp(-(ring ** 2 + (Y + 0.1) ** 2) / 0.03)
        return [s[0] * 0.8 + small[0] * 0.4, s[1] * 0.8 + small[1] * 0.4 + core * 0.7, s[2] * 0.8 + small[2] * 0.4]
    def push(v, t, dt, past):
        for i in range(3):
            v[i] *= 1 - 0.2 * dt
    def cloud(p, t):
        r = np.sqrt(p[0] ** 2 + p[1] ** 2 * 1.2 + p[2] ** 2)
        thread = np.clip(1 - abs(rough(p, 0.3, 1.7)) / 0.36, 0, 1)
        return thread * np.clip((0.5 - r) / 0.25, 0, 1) * (1 - 0.45 * t)
    run('curl', 24, begin, push, cloud, ease(0.05, 0.075), lambda t: 11 - 4 * t, swell=lambda t: (0.45 * (1 - t),) * 3)


which = args[3].split(',') if len(args) > 3 else ['burst', 'jet', 'curl']
for one in which:
    {'burst': burst, 'jet': jet, 'curl': curl}[one]()
