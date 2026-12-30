"""Signed distance modelling for the runner. Points are float32 arrays of shape (3, N).

A shape is a function from points to distances, negative inside. Everything visible on the
runner is composed from the functions in this file, then meshed with surface nets.
"""
import os
import numpy as np
from concurrent.futures import ThreadPoolExecutor

F = np.float32
# Seams, ribs and fasteners. Off while the game mesh is shaped, on for pictures and bakes.
DETAIL = True
POOL = ThreadPoolExecutor(int(os.environ.get('RUNNER_THREADS', 8)))


class Shape:
    __slots__ = ('f',)

    def __init__(self, f):
        self.f = f

    def __call__(self, p):
        return self.f(p)

    def __or__(self, other):
        return Shape(lambda p: np.minimum(self(p), other(p)))

    def __and__(self, other):
        return Shape(lambda p: np.maximum(self(p), other(p)))

    def __sub__(self, other):
        return Shape(lambda p: np.maximum(self(p), -other(p)))

    def __neg__(self):
        return Shape(lambda p: -self(p))

    def grow(self, r):
        return Shape(lambda p: self(p) - F(r))

    def union(self, other, k):
        return Shape(lambda p: smin(self(p), other(p), k))

    def cut(self, other, k=0.0, chamfer=0.0):
        """Remove `other`, leaving an edge with fillet k and an optional chamfer."""
        return Shape(lambda p: bevel(self(p), -other(p), k, chamfer))

    def clip(self, other, k=0.0, chamfer=0.0):
        """Keep what lies inside `other`."""
        return Shape(lambda p: bevel(self(p), other(p), k, chamfer))


def shape(f):
    return Shape(f)


# Combining distances -------------------------------------------------------

def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(F(k) - np.abs(a - b), 0) / F(k)
    return np.minimum(a, b) - h * h * F(k * 0.25)


def smax(a, b, k):
    return -smin(-a, -b, k)


def bevel(a, b, k=0.0, chamfer=0.0):
    """Intersection of two half spaces with a flat bevel, itself softened by k."""
    m = smax(a, b, k)
    if chamfer > 0:
        m = smax(m, (a + b) * F(0.70710678) + F(chamfer * 0.70710678), k)
    return m


def groove(d, line, width, depth, k=0.0008):
    """Cut a channel along |line| < width/2 into surface d. Narrow ones only exist in the textures, a light mesh would tear along them."""
    if not DETAIL and width < 0.012:
        return d
    region = np.maximum(np.abs(line) - F(width * 0.5), -(d + F(depth)))
    return smax(d, -region, k)


def raise_(d, area, height, k=0.001, slope=1.0):
    """Lift the surface by `height` where area < 0."""
    return smin(d, bevel(d - F(height), area, k, height * 0.6 * slope), k)


def sink(d, area, depth, k=0.001, slope=0.35):
    """Push the surface in by `depth` where area < 0, with walls that lean outward."""
    region = np.maximum(area - F(slope) * (d + F(depth)) + F(slope * depth), -(d + F(depth)))
    return smax(d, -region, k)


# Placement -----------------------------------------------------------------

class Frame:
    """Origin and rows of axes. Handedness is free, so mirrored frames model both sides."""

    def __init__(self, o, x, y, z):
        self.o = np.asarray(o, F).reshape(3, 1)
        self.r = np.stack([np.asarray(v, F) for v in (x, y, z)])

    def local(self, p):
        return self.r @ (p - self.o)

    def world(self, q):
        q = np.asarray(q, F)
        flat = q.ndim == 1
        w = self.r.T @ q.reshape(3, -1) + self.o
        return w[:, 0] if flat else w

    def at(self, s):
        return Shape(lambda p: s(self.local(p)))

    def moved(self, x=0, y=0, z=0):
        return Frame(self.world((x, y, z)), *self.r)

    def turned(self, axis, degrees):
        a = np.radians(degrees)
        c, s = np.cos(a), np.sin(a)
        i = 'xyz'.index(axis)
        j, k = (i + 1) % 3, (i + 2) % 3
        r = self.r.copy()
        r[j] = c * self.r[j] + s * self.r[k]
        r[k] = c * self.r[k] - s * self.r[j]
        return Frame(self.o[:, 0], *r)


def move(s, x=0, y=0, z=0):
    o = np.array([[x], [y], [z]], F)
    return Shape(lambda p: s(p - o))


def rotate(s, axis, degrees):
    f = Frame((0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1)).turned(axis, degrees)
    return f.at(s)


def mirror(s):
    """Same shape on both sides of x = 0."""
    return Shape(lambda p: s(np.stack([np.abs(p[0]), p[1], p[2]])))


# Solids ----------------------------------------------------------------------

def sphere(r, c=(0, 0, 0)):
    c = np.asarray(c, F).reshape(3, 1)
    return Shape(lambda p: np.sqrt(((p - c) ** 2).sum(0)) - F(r))


def ellipsoid(r, c=(0, 0, 0)):
    c = np.asarray(c, F).reshape(3, 1)
    r = np.asarray(r, F).reshape(3, 1)

    def f(p):
        q = (p - c) / r
        k0 = np.sqrt((q * q).sum(0))
        q = q / r
        k1 = np.sqrt((q * q).sum(0))
        return k0 * (k0 - 1) / np.maximum(k1, F(1e-6))
    return Shape(f)


def box(half, r=0.0, c=(0, 0, 0), chamfer=0.0):
    c = np.asarray(c, F).reshape(3, 1)
    h = np.asarray(half, F).reshape(3, 1) - F(r)

    def f(p):
        q = np.abs(p - c) - h
        d = np.sqrt((np.maximum(q, 0) ** 2).sum(0)) + np.minimum(q.max(0), 0) - F(r)
        if chamfer > 0:
            e = q + F(r)
            s = np.maximum(np.maximum(e[0] + e[1], e[1] + e[2]), e[0] + e[2])
            d = smax(d, (s + F(chamfer)) * F(0.70710678), 0.002)
        return d
    return Shape(f)


def round_cone(a, b, ra, rb):
    a, b = np.asarray(a, F), np.asarray(b, F)
    ba = b - a
    l2 = float(ba @ ba)
    rr = ra - rb
    a2 = l2 - rr * rr
    il2 = 1.0 / l2

    def f(p):
        pa = p - a.reshape(3, 1)
        y = ba @ pa
        z = y - F(l2)
        x = pa * F(l2) - ba.reshape(3, 1) * y
        x2 = (x * x).sum(0)
        y2 = y * y * F(l2)
        z2 = z * z * F(l2)
        k = F(np.sign(rr) * rr * rr) * x2
        d = (np.sqrt(np.maximum(x2 * F(a2 * il2), 0)) + y * F(rr)) * F(il2) - F(ra)
        c1 = np.sign(z) * F(a2) * z2 > k
        c2 = np.sign(y) * F(a2) * y2 < k
        d = np.where(c2, np.sqrt(x2 + y2) * F(il2) - F(ra), d)
        return np.where(c1, np.sqrt(x2 + z2) * F(il2) - F(rb), d)
    return Shape(f)


def capsule(a, b, r):
    a, b = np.asarray(a, F), np.asarray(b, F)
    ba = b - a
    l2 = float(ba @ ba)

    def f(p):
        pa = p - a.reshape(3, 1)
        t = np.clip((ba @ pa) / F(l2), 0, 1)
        return np.sqrt(((pa - ba.reshape(3, 1) * t) ** 2).sum(0)) - F(r)
    return Shape(f)


def cylinder(a, b, r, k=0.0, chamfer=0.0):
    a, b = np.asarray(a, F), np.asarray(b, F)
    ba = b - a
    l = float(np.sqrt(ba @ ba))
    n = ba / F(l)

    def f(p):
        pa = p - a.reshape(3, 1)
        t = n @ pa
        rad = np.sqrt(np.maximum((pa * pa).sum(0) - t * t, 0)) - F(r)
        cap = np.abs(t - F(l / 2)) - F(l / 2)
        return bevel(rad, cap, k, chamfer)
    return Shape(f)


def torus(R, r, c=(0, 0, 0), axis='z', flat=1.0):
    c = np.asarray(c, F).reshape(3, 1)
    i = 'xyz'.index(axis)
    j, k = (i + 1) % 3, (i + 2) % 3

    def f(p):
        q = p - c
        a = np.sqrt(q[j] ** 2 + q[k] ** 2) - F(R)
        return np.sqrt(a * a + (q[i] / F(flat)) ** 2) - F(r)
    return Shape(f)


def half(n, c):
    """Half space, inside on the side n points away from."""
    n = np.asarray(n, F)
    n = n / F(np.sqrt(n @ n))
    o = F(n @ np.asarray(c, F))
    return Shape(lambda p: n @ p - o)


def rolled(sides, r):
    """What lies inside all sides, as one curve: every edge between them is rolled with a radius of about r."""
    top, sum_ = None, None
    for e in sides:
        e = e + F(r)
        top = e if top is None else np.maximum(top, e)
        e = np.maximum(e, 0)
        sum_ = e * e if sum_ is None else sum_ + e * e
    return np.minimum(top, 0) + np.sqrt(sum_) - F(r)


def hull(c, planes, edge=0.006, k=0.0008, both=True, curve=0.0):
    """Forged block: what lies inside all planes. Faces stay truly flat and every edge gets a bevel of the same width.

    A plane is (yaw, pitch, distance from c) in degrees and metres. Yaw 0 faces ahead (+y), 90 outward (+x), 180 back.
    With `both`, the block is the same on the two sides of x = 0. With `curve` its faces flow into each other over that radius instead.
    """
    c = np.asarray(c, float)
    rows = []
    for yaw, pitch, dist in planes:
        a, e = np.radians(yaw), np.radians(pitch)
        n = np.array([np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)])
        rows.append((n, dist))
        if both and abs(n[0]) > 1e-6:
            rows.append((n * (-1, 1, 1), dist))
    N, D = np.array([x[0] for x in rows]), np.array([x[1] for x in rows])
    if curve:
        W = D + N @ c
        return Shape(lambda p: rolled((F(n[0]) * p[0] + F(n[1]) * p[1] + F(n[2]) * p[2] - F(w) for n, w in zip(N, W)), curve))
    faces = len(N)
    for i in range(faces):
        for j in range(i):
            t = np.arccos(np.clip(N[i] @ N[j], -1, 1))
            if 0.05 < t < 2.3:
                m = N[i] + N[j]
                l = np.linalg.norm(m)
                N, D = np.vstack([N, m / l]), np.append(D, (D[i] + D[j]) / l - edge / 2 * np.tan(t / 2))
    # Bevels that never reach the surface are left out.
    rays = np.random.default_rng(0).normal(size=(60000, 3))
    rays /= np.linalg.norm(rays, axis=1)[:, None]
    reach = rays @ N.T
    first = np.where(reach > 1e-6, D / np.maximum(reach, 1e-6), 9e9).argmin(1)
    use = np.unique(first)
    N, W = N[use].astype(F), (D[use] + N[use] @ c).astype(F)

    def f(p):
        d = None
        for n, w in zip(N, W):
            e = n[0] * p[0] + n[1] * p[1] + n[2] * p[2] - w
            d = e if d is None else smax(d, e, k)
        return d
    return Shape(f)


def facet(angles, rows, chamfer=0.004, k=0.001, soft=0.003, curve=0.0):
    """A limb with flat sides. Each side faces an angle around z (0 outward, 90 ahead) and has its distance given at every height.

    rows: (z, distance of each side). Between rows the sides are flat, so every row leaves a ridge that is `soft` wide.
    With `curve` the sides become one curve around the limb, as plate that was rolled over a former.
    """
    r = np.asarray(rows, float)
    n = 1600
    grid = np.linspace(r[0, 0] - 0.1, r[-1, 0] + 0.1, n)
    step = grid[1] - grid[0]
    width = max(int(soft / step), 1)
    kernel = np.hanning(width + 2)[1:-1]
    kernel /= kernel.sum()
    sides = []
    for i, a in enumerate(angles):
        z, h = r[:, 0], r[:, i + 1]
        lo, hi = (h[1] - h[0]) / (z[1] - z[0]), (h[-1] - h[-2]) / (z[-1] - z[-2])
        v = np.where(grid < z[0], h[0] + (grid - z[0]) * lo, np.where(grid > z[-1], h[-1] + (grid - z[-1]) * hi, np.interp(grid, z, h)))
        v = np.convolve(np.pad(v, width, 'reflect', reflect_type='odd'), kernel, 'same')[width:-width]
        t = np.radians(a)
        sides.append((F(np.cos(t)), F(np.sin(t)), v.astype(F), np.gradient(v, step).astype(F)))
    z0 = F(grid[0])

    def along(p):
        t = np.clip((p[2] - z0) / F(step), 0, n - 1.001)
        i = t.astype(np.int32)
        a = (t - i).astype(F)
        for nx, ny, v, s in sides:
            yield (nx * p[0] + ny * p[1] - (v[i] + (v[i + 1] - v[i]) * a)) / np.sqrt(1 + s[i] ** 2)
    if curve:
        # A curve lies a little inside its sides. It grows by that, so the limb keeps its girth.
        mid = float((r[0, 0] + r[-1, 0]) / 2)
        spots = np.array([[np.cos(np.radians(a)) * h, np.sin(np.radians(a)) * h, mid] for a, h in ((a, np.interp(mid, r[:, 0], r[:, i + 1])) for i, a in enumerate(angles))], F).T
        less = F(np.mean(rolled(along(spots), curve)) * 0.8)
        return Shape(lambda p: rolled(along(p), curve) - less)

    def f(p):
        d = None
        for e in along(p):
            d = e if d is None else bevel(d, e, k, chamfer)
        return d
    return Shape(f)


def slab(axis, lo, hi):
    i = 'xyz'.index(axis)
    m, h = F((lo + hi) / 2), F((hi - lo) / 2)
    return Shape(lambda p: np.abs(p[i] - m) - h)


# Curves ----------------------------------------------------------------------

def catmull(points, n):
    """Points along a centripetal-ish Catmull-Rom curve through `points`."""
    pts = np.asarray(points, np.float64)
    m = len(pts)
    ext = np.vstack([2 * pts[0] - pts[1], pts, 2 * pts[-1] - pts[-2]])
    t = np.linspace(0, m - 1, n)
    i = np.minimum(t.astype(int), m - 2)
    u = (t - i)[:, None]
    a, b, c, d = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
    return 0.5 * ((2 * b) + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u ** 2 + (3 * b - a - 3 * c + d) * u ** 3)


def tube(points, r, ribs=0.0, pitch=0.01, n=28):
    """Hose through the points. Ribs is the depth of its rings."""
    q = catmull(points, n).astype(F)
    seg = q[1:] - q[:-1]
    ln = np.sqrt((seg ** 2).sum(1))
    s0 = np.concatenate([[0], np.cumsum(ln)])

    def f(p):
        best = np.full(p.shape[1], F(9e9))
        arc = np.zeros(p.shape[1], F)
        for i in range(len(seg)):
            pa = p - q[i].reshape(3, 1)
            t = np.clip((seg[i] @ pa) / F(ln[i] ** 2), 0, 1)
            d = ((pa - seg[i].reshape(3, 1) * t) ** 2).sum(0)
            m = d < best
            best = np.where(m, d, best)
            arc = np.where(m, F(s0[i]) + t * F(ln[i]), arc)
        d = np.sqrt(best) - F(r)
        if ribs:
            d = d - F(ribs) * rib(arc, pitch)
        return d
    return Shape(f)


def fastener(d, p, at, r=0.0065):
    """A round bolt set flush in the surface: a ring channel and a slot."""
    if not DETAIL:
        return d
    q = p - np.asarray(at, F).reshape(3, 1)
    l = np.sqrt((q * q).sum(0))
    ring = np.maximum(np.abs(l - F(r)) - F(0.0011), -(d + F(0.0022)))
    slot = np.maximum(np.maximum(np.abs(q[0] * F(0.31) + q[1] * F(0.52) + q[2] * F(0.79)) - F(0.0009), l - F(r * 0.62)), -(d + F(0.0016)))
    return smax(smax(d, -ring, 0.0006), -slot, 0.0005)


def on_surface(s, start, direction, steps=60):
    """Walk from outside to the surface. Used to place fasteners."""
    p = np.asarray(start, F).reshape(3, 1).copy()
    v = np.asarray(direction, F).reshape(3, 1)
    v = v / np.sqrt((v * v).sum())
    for _ in range(steps):
        p += v * s(p) * F(0.8)
    return p[:, 0]


def rib(s, pitch):
    """Rounded ring profile in 0..1, broad crest and narrow valley."""
    if not DETAIL:
        return F(0.72)
    t = s / F(pitch)
    t = np.abs(t - np.floor(t) - F(0.5)) * 2
    return np.sqrt(np.maximum(1 - t * t * t * t, 0)).astype(F)


def fillet_polygon(corners, steps=7):
    """Closed outline from (x, y, radius) corners."""
    c = [(np.array(p[:2], float), p[2] if len(p) > 2 else 0.0) for p in corners]
    out = []
    n = len(c)
    for i in range(n):
        p, r = c[i]
        a, b = c[i - 1][0] - p, c[(i + 1) % n][0] - p
        la, lb = np.hypot(*a), np.hypot(*b)
        a, b = a / la, b / lb
        ang = np.arccos(np.clip(a @ b, -1, 1))
        if r <= 0 or ang > 3.10:
            out.append(p)
            continue
        t = min(r / np.tan(ang / 2), la * 0.49, lb * 0.49)
        p0, p1 = p + a * t, p + b * t
        for u in np.linspace(0, 1, steps):
            # A conic close to a circular arc.
            w = np.sin(ang / 2)
            den = (1 - u) ** 2 + 2 * w * u * (1 - u) + u ** 2
            out.append(((1 - u) ** 2 * p0 + 2 * w * u * (1 - u) * p + u ** 2 * p1) / den)
    return np.array(out)


class Outline:
    """Distance to a closed 2D outline, stored on a grid and read with quadratic B-splines."""

    def __init__(self, corners, steps=7, h=0.0015, pad=0.05, smooth=False):
        pts = catmull_loop(corners) if smooth else fillet_polygon(corners, steps)
        lo, hi = pts.min(0) - pad, pts.max(0) + pad
        nx, ny = (np.ceil((hi - lo) / h).astype(int) + 1)
        gx = lo[0] + np.arange(nx) * h
        gy = lo[1] + np.arange(ny) * h
        X, Y = np.meshgrid(gx, gy, indexing='ij')
        best = np.full(X.shape, 9e9)
        inside = np.zeros(X.shape, bool)
        q = np.roll(pts, -1, 0)
        for (ax, ay), (bx, by) in zip(pts, q):
            ex, ey = bx - ax, by - ay
            wx, wy = X - ax, Y - ay
            t = np.clip((wx * ex + wy * ey) / max(ex * ex + ey * ey, 1e-12), 0, 1)
            best = np.minimum(best, (wx - ex * t) ** 2 + (wy - ey * t) ** 2)
            if ay != by:
                c = (ay > Y) != (by > Y)
                inside ^= c & (X < (bx - ax) * (Y - ay) / (by - ay) + ax)
        d = np.sqrt(best)
        self.g = np.where(inside, -d, d).astype(F)
        self.lo, self.h, self.n = lo, h, (nx, ny)
        self.pts = pts

    def __call__(self, x, y):
        nx, ny = self.n
        u = (x - F(self.lo[0])) / F(self.h)
        v = (y - F(self.lo[1])) / F(self.h)
        cu, cv = np.clip(u, 1.5, nx - 2.6), np.clip(v, 1.5, ny - 2.6)
        out = np.sqrt((u - cu) ** 2 + (v - cv) ** 2) * F(self.h)
        i, j = np.floor(cu + F(0.5)).astype(np.int32), np.floor(cv + F(0.5)).astype(np.int32)
        a, b = cu - i, cv - j
        wa = (F(0.5) * (F(0.5) - a) ** 2, F(0.75) - a * a, F(0.5) * (F(0.5) + a) ** 2)
        wb = (F(0.5) * (F(0.5) - b) ** 2, F(0.75) - b * b, F(0.5) * (F(0.5) + b) ** 2)
        flat = self.g.ravel()
        base = i * ny + j
        r = np.zeros(x.shape, F)
        for m in range(3):
            row = base + (m - 1) * ny
            r += wa[m] * (wb[0] * flat[row - 1] + wb[1] * flat[row] + wb[2] * flat[row + 1])
        return (r + out).astype(F)

    def grow(self, r):
        return Grown(self, r)


class Grown:
    def __init__(self, o, r):
        self.o, self.r = o, F(r)

    def __call__(self, x, y):
        return self.o(x, y) - self.r


def catmull_loop(points, per=10):
    pts = np.asarray([p[:2] for p in points], float)
    n = len(pts)
    out = []
    for i in range(n):
        a, b, c, d = pts[i - 1], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
        for u in np.arange(per) / per:
            out.append(0.5 * ((2 * b) + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u ** 2 + (3 * b - a - 3 * c + d) * u ** 3))
    return np.array(out)


def extrude(outline, axis='y', lo=-9.0, hi=9.0, k=0.0, chamfer=0.0):
    """Prism over an outline. axis y reads (x, z), axis x reads (y, z), axis z reads (x, y)."""
    a, b = {'y': (0, 2), 'x': (1, 2), 'z': (0, 1)}[axis]
    i = 'xyz'.index(axis)
    m, h = F((lo + hi) / 2), F((hi - lo) / 2)

    def f(p):
        d = outline(p[a], p[b])
        if hi - lo > 10:
            return d
        return bevel(d, np.abs(p[i] - m) - h, k, chamfer)
    return Shape(f)


def wrap(outline, radius, axis_x=0.0, axis_y=0.0, front=90.0):
    """Outline drawn on a cylinder around z. Its x is arc length at `radius`, 0 at angle `front`."""
    a0 = np.radians(front)
    ca, sa = F(np.cos(a0)), F(np.sin(a0))

    def f(p):
        x, y = p[0] - F(axis_x), p[1] - F(axis_y)
        # Rotate so that the front lies on +x before atan2, which keeps the cut at the back.
        ang = np.arctan2(-x * sa + y * ca, x * ca + y * sa)
        return outline(-ang * F(radius), p[2])
    return Shape(f)


def revolve(outline, axis='z'):
    """Solid of revolution. The outline is (radius, height)."""
    i = 'xyz'.index(axis)
    j, k = (i + 1) % 3, (i + 2) % 3
    return Shape(lambda p: outline(np.sqrt(p[j] ** 2 + p[k] ** 2), p[i]))


def loft(stations, n=1200, caps=0.01, steep=2.0):
    """Superellipse sections along z.

    A station is (z, cx, cy, half width, front depth, back depth, exponent). Raise `steep` for domes,
    where the surface faces along z.
    """
    s = np.asarray(stations, float)
    z = s[:, 0]
    grid = np.linspace(z[0], z[-1], n)
    cols = [pchip(z, s[:, c], grid).astype(F) for c in range(1, 7)]
    z0, z1 = z[0], z[-1]
    step = (z1 - z0) / (n - 1)
    slopes = [np.gradient(c, step).astype(F) for c in cols[:5]]

    def f(p):
        t = np.clip((p[2] - F(z0)) / F(step), 0, n - 1.001)
        i = t.astype(np.int32)
        a = t - i
        cx, cy, rx, rf, rb, e = (c[i] + (c[i + 1] - c[i]) * a for c in cols)
        sx, sy, srx, srf, srb = (c[i] for c in slopes)
        x, y = p[0] - cx, p[1] - cy
        front = y > 0
        ry = np.where(front, rf, rb)
        sry = np.where(front, srf, srb)
        u, v = np.abs(x) / rx, np.abs(y) / ry
        m = np.maximum(np.maximum(u, v), F(1e-6))
        un, vn = u / m, v / m
        ku = un ** (e - 1)
        kv = vn ** (e - 1)
        s_ = (ku * un + kv * vn) ** (1 / e)
        k = m * s_
        c = s_ ** (1 - e)
        gu, gv = c * ku, c * kv
        gx = gu / rx
        gy = gv / ry
        gz = gu * (u * srx + np.sign(x) * sx) / rx + gv * (v * sry + np.sign(y) * sy) / ry
        d = (k - 1) / np.sqrt(gx * gx + gy * gy + np.minimum(gz * gz, F(steep) * (gx * gx + gy * gy)))
        return smax(d, np.maximum(F(z0) - p[2], p[2] - F(z1)), caps)
    return Shape(f)


def pchip(x, y, q):
    """Monotone cubic interpolation, so sections never overshoot."""
    h = np.diff(x)
    dl = np.diff(y) / h
    m = np.zeros_like(y)
    for i in range(1, len(x) - 1):
        if dl[i - 1] * dl[i] > 0:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / dl[i - 1] + w2 / dl[i])
    m[0], m[-1] = dl[0], dl[-1]
    i = np.clip(np.searchsorted(x, q) - 1, 0, len(h) - 1)
    t = (q - x[i]) / h[i]
    t2, t3 = t * t, t * t * t
    return ((2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h[i] * m[i]
            + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * h[i] * m[i + 1])


# Evaluation and meshing --------------------------------------------------------

def evaluate(f, p, chunk=120_000):
    p = np.asarray(p, F)
    n = p.shape[1]
    if n <= chunk:
        return f(p).astype(F)
    parts = [p[:, i:i + chunk] for i in range(0, n, chunk)]
    return np.concatenate(list(POOL.map(lambda q: f(q).astype(F), parts)))


TETRA = np.array([[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1]], F)


def gradient(f, p, eps=0.0004):
    g = np.zeros_like(p)
    for t in TETRA:
        g += t.reshape(3, 1) * evaluate(f, p + t.reshape(3, 1) * F(eps))
    ln = np.sqrt((g * g).sum(0))
    return g / np.maximum(ln, F(1e-12)), ln / F(4 * eps)


def bounds(f, lo, hi, h=0.012):
    """Tight box around the surface inside a generous one."""
    ax = [np.arange(lo[i], hi[i] + h, h, dtype=F) for i in range(3)]
    g = np.stack([a.ravel() for a in np.meshgrid(*ax, indexing='ij')])
    m = evaluate(f, g) < h * 0.9
    if not m.any():
        raise ValueError('empty shape')
    q = g[:, m]
    return q.min(1) - 1.6 * h, q.max(1) + 1.6 * h


def mesh(f, lo, hi, h, project=2, tight=True, sharp=False):
    """Surface nets over a sparse set of blocks. Returns vertices (N, 3) and quads (M, 4). `sharp` puts vertices on creases instead of rounding them."""
    lo, hi = np.asarray(lo, F), np.asarray(hi, F)
    if tight:
        lo, hi = bounds(f, lo, hi)
    B = 8
    nb = np.ceil((hi - lo) / (h * B)).astype(int) + 1
    n = nb * B
    c = [lo[i] + (np.arange(nb[i]) * B + (B - 1) / 2) * h for i in range(3)]
    g = np.stack([a.ravel() for a in np.meshgrid(*c, indexing='ij')]).astype(F)
    dc = evaluate(f, g)
    keep = np.abs(dc) < (0.87 * B * h * 1.35 + 2 * h)
    D = np.where(dc < 0, F(-1), F(1)).reshape(nb)
    D = np.repeat(np.repeat(np.repeat(D, B, 0), B, 1), B, 2)
    off = np.stack([a.ravel() for a in np.meshgrid(*[np.arange(B)] * 3, indexing='ij')])
    ids = np.stack(np.unravel_index(np.nonzero(keep)[0], nb))
    for s in range(0, ids.shape[1], 4000):
        cell = (ids[:, s:s + 4000, None] * B + off[:, None, :]).reshape(3, -1)
        D[cell[0], cell[1], cell[2]] = evaluate(f, cell.astype(F) * F(h) + lo.reshape(3, 1))
    S = D < 0
    count = np.zeros(tuple(n - 1), np.uint8)
    corner = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    view = lambda A, o: A[o[0]:n[0] - 1 + o[0], o[1]:n[1] - 1 + o[1], o[2]:n[2] - 1 + o[2]]
    for o in corner:
        count += view(S, o)
    act = np.flatnonzero((count > 0) & (count < 8))
    dims = tuple(n - 1)
    ijk = np.stack(np.unravel_index(act, dims))
    acc = np.zeros((3, len(act)), F)
    cnt = np.zeros(len(act), F)
    for a in range(3):
        b, c_ = (a + 1) % 3, (a + 2) % 3
        for u in (0, 1):
            for v in (0, 1):
                o = np.zeros(3, int)
                o[b], o[c_] = u, v
                e = np.eye(3, dtype=int)[a]
                p0 = ijk + o[:, None]
                p1 = p0 + e[:, None]
                d0, d1 = D[p0[0], p0[1], p0[2]], D[p1[0], p1[1], p1[2]]
                m = (d0 < 0) != (d1 < 0)
                t = np.where(m, d0 / np.where(m, d0 - d1, 1), 0)
                for x in range(3):
                    acc[x] += np.where(m, o[x] + (t if x == a else 0), 0)
                cnt += m
    vert = (ijk + acc / cnt) * F(h) + lo.reshape(3, 1)
    vert = vert.astype(F)
    quads = []
    # Planes through the surface around each cell: sums of n n', of n (n . p) and of p.
    planes, middle = np.zeros((9, len(act))), np.zeros((4, len(act)))
    for a in range(3):
        b, c_ = (a + 1) % 3, (a + 2) % 3
        lo_i = [slice(None)] * 3
        hi_i = [slice(None)] * 3
        lo_i[a], hi_i[a] = slice(0, -1), slice(1, None)
        s0, s1 = S[tuple(lo_i)], S[tuple(hi_i)]
        x = np.stack(np.nonzero(s0 != s1))
        ok = (x[b] > 0) & (x[c_] > 0) & (x[b] < n[b] - 1) & (x[c_] < n[c_] - 1)
        x = x[:, ok]
        inside = s0[x[0], x[1], x[2]]
        eb, ec = np.eye(3, dtype=int)[b][:, None], np.eye(3, dtype=int)[c_][:, None]
        ring = [x - eb - ec, x - ec, x, x - eb]
        q = np.stack([np.searchsorted(act, np.ravel_multi_index(tuple(r), dims)) for r in ring], 1)
        if sharp:
            e = np.eye(3, dtype=int)[a][:, None]
            d0, d1 = D[x[0], x[1], x[2]], D[x[0] + e[0], x[1] + e[1], x[2] + e[2]]
            p = x.astype(F) + e * (d0 / (d0 - d1))
            p = p * F(h) + lo.reshape(3, 1)
            for _ in range(2):
                g, ln = gradient(f, p, 0.0003)
                p[a] -= np.clip(evaluate(f, p) * g[a] / np.maximum(ln, 0.3) / np.maximum(g[a] ** 2, 0.05), -h * 0.3, h * 0.3)
            g, _ = gradient(f, p, 0.0003)
            s_ = (g * p).sum(0)
            rows = [g[0] * g[0], g[0] * g[1], g[0] * g[2], g[1] * g[1], g[1] * g[2], g[2] * g[2], g[0] * s_, g[1] * s_, g[2] * s_]
            for k in range(4):
                for r, v in enumerate(rows):
                    planes[r] += np.bincount(q[:, k], v, len(act))
                for r in range(3):
                    middle[r] += np.bincount(q[:, k], p[r], len(act))
                middle[3] += np.bincount(q[:, k], minlength=len(act))
        q[~inside] = q[~inside][:, ::-1]
        quads.append(q)
    quads = np.concatenate(quads)
    if sharp:
        m = middle[:3] / np.maximum(middle[3], 1)
        A = planes[[0, 1, 2, 1, 3, 4, 2, 4, 5]].T.reshape(-1, 3, 3)
        away = planes[6:].T - np.einsum('nij,jn->ni', A, m)
        move = np.linalg.solve(A + np.eye(3) * 0.03, away[..., None])[..., 0].T
        cell = ijk * h + lo.reshape(3, 1)
        found = np.clip(m + move, cell - 0.05 * h, cell + 1.05 * h)
        return np.where(middle[3] > 0, found, vert).T.astype(F), quads
    for _ in range(project):
        d = evaluate(f, vert)
        g, ln = gradient(f, vert, max(h * 0.25, 0.0003))
        vert -= g * np.clip(d / np.maximum(ln, 0.4), -h * 0.5, h * 0.5)
    return vert.T, quads
