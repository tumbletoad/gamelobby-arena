"""Animation toolkit: keyed controls, limb solving and clips.

A clip is made of controls (pelvis, spine, feet, hands ...) that carry keys. Curves pass through the
keys with flat tangents at every extreme, so motion eases by itself and never overshoots by accident.
Units are metres, seconds and degrees. The runner faces +y. Positive x turns lift the front.
"""
import numpy as np
import skeleton as sk
from skeleton import euler, half_turn, unit, SIDES, INDEX

HANG = np.eye(3)                       # Limb frame of an arm or leg that hangs straight down.
THIGH = np.linalg.norm(sk.JOINTS['R']['knee'] - sk.JOINTS['R']['hip'])
SHIN = np.linalg.norm(sk.JOINTS['R']['ankle'] - sk.JOINTS['R']['knee'])
UPPER = np.linalg.norm(sk.JOINTS['R']['elbow'] - sk.JOINTS['R']['shoulder'])
FORE = np.linalg.norm(sk.JOINTS['R']['wrist'] - sk.JOINTS['R']['elbow'])
FOOT0 = {s: sk.REST_ROT[INDEX['foot' + s]] for s in 'RL'}
BALL = {s: FOOT0[s].T @ (sk.JOINTS[s]['ball'] - sk.JOINTS[s]['ankle']) for s in 'RL'}
SOLE = float(sk.JOINTS['R']['ball'][2])   # Height of the ball joint when the sole is flat.


def curve(keys, t, loop=0.0):
    """Values at times t. keys: (time, value) or (time, value, slope scale). loop is the period, 0 for none."""
    keys = sorted(keys, key=lambda k: k[0])
    kt = np.array([k[0] for k in keys], float)
    kv = np.array([np.atleast_1d(np.asarray(k[1], float)) for k in keys])
    ks = np.array([k[2] if len(k) > 2 else 1.0 for k in keys])
    t = np.asarray(t, float)
    if len(kt) == 1:
        return np.repeat(kv, len(t), 0)
    if loop:
        t = kt[0] + np.mod(t - kt[0], loop)
        kt = np.concatenate([[kt[-1] - loop], kt, [kt[0] + loop, kt[1] + loop]])
        kv = np.concatenate([kv[-1:], kv, kv[:2]])
        ks = np.concatenate([ks[-1:], ks, ks[:2]])
    h = np.diff(kt)
    d = np.diff(kv, axis=0) / h[:, None]
    m = np.zeros_like(kv)
    for i in range(1, len(kt) - 1):
        # Flat at extremes, otherwise the weighted mean slope limited so that it cannot overshoot.
        a, b = d[i - 1], d[i]
        s = (a * h[i] + b * h[i - 1]) / (h[i] + h[i - 1])
        lim = 3 * np.minimum(np.abs(a), np.abs(b))
        m[i] = np.where(a * b <= 0, 0, np.sign(s) * np.minimum(np.abs(s), lim)) * ks[i]
    if not loop:
        m[0], m[-1] = 0, 0
    i = np.clip(np.searchsorted(kt, t, 'right') - 1, 0, len(h) - 1)
    u = np.clip((t - kt[i]) / h[i], 0, 1)[:, None]
    H = h[i][:, None]
    return ((2 * u ** 3 - 3 * u ** 2 + 1) * kv[i] + (u ** 3 - 2 * u ** 2 + u) * H * m[i]
            + (-2 * u ** 3 + 3 * u ** 2) * kv[i + 1] + (u ** 3 - u ** 2) * H * m[i + 1])


def hermite(p0, v0, p1, v1, h, u):
    return ((2 * u ** 3 - 3 * u ** 2 + 1) * p0 + (u ** 3 - 2 * u ** 2 + u) * h * v0 + (-2 * u ** 3 + 3 * u ** 2) * p1 + (u ** 3 - u ** 2) * h * v1)


def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def follow(x, dt, frequency, damping=0.6, loop=False):
    """A damped spring that chases x. Gives loose parts their drag and settle."""
    x = np.asarray(x, float)
    w = 2 * np.pi * frequency
    y, v = x[0].copy(), np.zeros_like(x[0])
    out = np.empty_like(x)
    sub = max(1, int(np.ceil(dt * w * 4)))
    for lap in range(3 if loop else 1):
        for i in range(len(x)):
            for _ in range(sub):
                a = w * w * (x[i] - y) - 2 * damping * w * v
                v = v + a * dt / sub
                y = y + v * dt / sub
            out[i] = y
    return out


def rotation(axis, degrees):
    a = np.radians(degrees)
    x, y, z = unit(np.asarray(axis, float))
    c, s = np.cos(a), np.sin(a)
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                     [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                     [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])


def blend(a, b, w):
    return a @ half_turn(a.T @ b, w) if w > 0 else a


def reach(root, target, l1, l2, bend):
    """Two-bone solve. `bend` is the side the end folds toward. Returns both limb frames."""
    d = target - root
    l = np.linalg.norm(d)
    # The last few percent of reach are approached softly, so knees never snap straight.
    top = (l1 + l2) * 0.999
    soft = top * 0.965
    if l > soft:
        l = soft + (top - soft) * (1 - np.exp(-(l - soft) / (top - soft)))
    l = max(l, abs(l1 - l2) * 1.02 + 1e-4)
    d = unit(d)
    y = np.asarray(bend, float) - d * (np.asarray(bend, float) @ d)
    y = unit(y) if np.linalg.norm(y) > 1e-6 else unit(np.cross(d, [1, 0, 0.01]))
    a = np.arccos(np.clip((l1 * l1 + l * l - l2 * l2) / (2 * l1 * l), -1, 1))
    k = np.arccos(np.clip((l1 * l1 + l2 * l2 - l * l) / (2 * l1 * l2), -1, 1))
    d1 = d * np.cos(a) - y * np.sin(a)
    x = np.cross(y, -d)
    d2 = rotation(x, np.degrees(np.pi - k)) @ d1

    def frame(v):
        return np.stack([x, np.cross(-v, x), -v], 1)
    return frame(d1), frame(d2)


DEFAULT = {
    'pelvis': (0, 0, 0), 'pelvisR': (0, 0, 0), 'spine': (0, 0, 0), 'chest': (0, 0, 0), 'head': (0, 0, 0), 'headW': 1.0,
    'clavR': (0, 0, 0), 'clavL': (0, 0, 0),
    # Arms by angles: swing forward, out to the side, twist inward, elbow.
    'armR': (4, 10, 0, 18), 'armL': (4, 14, 0, 24), 'handR': (0, 0, 0), 'handL': (0, 0, 0),
    # Legs by feet: place of the ball joint and turn of the foot.
    'ballR': tuple(sk.JOINTS['R']['ball']), 'ballL': tuple(sk.JOINTS['L']['ball']), 'footR': (0, 0, 0), 'footL': (0, 0, 0),
    'kneeR': 0.0, 'kneeL': 0.0, 'toeR': 0.0, 'toeL': 0.0,
    # Legs by angles, used where legW is 1: swing forward, out, twist, knee, ankle.
    'legR': (0, 0, 0, 0, 0), 'legL': (0, 0, 0, 0, 0), 'legWR': 0.0, 'legWL': 0.0,
    'curlR': (0.35, 0.4, 0.45, 0.25), 'curlL': (0.35, 0.4, 0.45, 0.25), 'ramhead': 0.0, 'ramvent': 0.0,
    # A tool held in both hands, see holds.py. Weight 0 leaves the arms to their angles.
}


def pose(c):
    """Solves one frame of controls. Returns world positions and frames of all bones."""
    g = lambda k: np.asarray(c.get(k, DEFAULT[k]), float)
    n = len(sk.NAMES)
    P, R = np.zeros((n, 3)), np.zeros((n, 3, 3))
    done = np.zeros(n, bool)

    def put(name, rot):
        i = INDEX[name]
        p = sk.PARENT[i]
        P[i] = P[p] + R[p] @ sk.LOCAL_POS[i]
        R[i] = rot
        done[i] = True
        return i

    def rest(name):
        i = INDEX[name]
        return R[sk.PARENT[i]] @ sk.LOCAL_ROT[i]
    R[0] = np.eye(3)
    done[0] = True
    i = INDEX['pelvis']
    P[i], R[i], done[i] = sk.LOCAL_POS[i] + g('pelvis'), euler(*g('pelvisR')), True
    s = g('spine')
    for name, share in (('spine1', 0.32), ('spine2', 0.36), ('chest', 0.32)):
        put(name, rest(name) @ euler(*(s * share)))
    if g('chest').any():
        R[INDEX['chest']] = R[INDEX['chest']] @ euler(*g('chest'))
    chest = R[INDEX['chest']]
    look = blend(chest, euler(*g('head')), float(c.get('headW', 1.0)))
    put('neck', blend(chest, look, 0.45))
    put('head', look)
    for s, m in SIDES.items():
        q = g('clav' + s) * (1, m, m)
        put('clavicle' + s, rest('clavicle' + s) @ euler(*q))
        grip = c.get('grip' + s)
        if grip is not None:
            at, hold, elbow = grip
            i = INDEX['upperarm' + s]
            root = P[sk.PARENT[i]] + R[sk.PARENT[i]] @ sk.LOCAL_POS[i]
            up, lo = reach(root, np.asarray(at, float), UPPER, FORE, -np.asarray(elbow, float))
            put('upperarm' + s, up)
            put('forearm' + s, lo)
            put('hand' + s, np.asarray(hold, float))
        else:
            swing, out, twist, bend = g('arm' + s)
            up = R[INDEX['chest']] @ rotation((1, 0, 0), swing) @ rotation((0, 1, 0), -out * m) @ rotation((0, 0, 1), twist * m)
            put('upperarm' + s, up)
            put('forearm' + s, up @ rotation((1, 0, 0), bend))
            hx, hy, hz = g('hand' + s)
            put('hand' + s, R[INDEX['forearm' + s]] @ euler(hx, hy * m, hz * m))
        curl = g('curl' + s)
        for f, k in (('index', 0), ('middle', 1), ('ring', 2)):
            put(f + '1' + s, rest(f + '1' + s) @ euler(y=72 * curl[k] * m))
            put(f + '2' + s, rest(f + '2' + s) @ euler(y=(96 * curl[k] - 6) * m))
        put('thumb1' + s, rest('thumb1' + s) @ euler(y=34 * curl[3] * m, x=10 * curl[3]))
        put('thumb2' + s, rest('thumb2' + s) @ euler(y=46 * curl[3] * m))
        # Legs
        i = INDEX['thigh' + s]
        pel = R[INDEX['pelvis']]
        hip = P[INDEX['pelvis']] + pel @ sk.LOCAL_POS[i]
        w = float(c.get('legW' + s, 0.0))
        swing, out, twist, knee, ankle = g('leg' + s)
        up_a = pel @ rotation((1, 0, 0), swing) @ rotation((0, 1, 0), -out * m) @ rotation((0, 0, 1), -twist * m)
        lo_a = up_a @ rotation((1, 0, 0), -knee)
        ft_a = lo_a @ rotation((1, 0, 0), ankle)
        if w < 1:
            foot = euler(*(g('foot' + s) * (1, m, 1))) @ FOOT0[s]
            at = g('ball' + s) - foot @ BALL[s]
            heading = np.degrees(np.arctan2(-pel[0, 1], pel[1, 1]))
            toe_way = g('foot' + s)[2] + np.degrees(np.arctan2(-FOOT0[s][0, 1], FOOT0[s][1, 1]))
            diff = (toe_way - heading + 180) % 360 - 180
            pole = euler(z=heading + 0.55 * np.clip(diff, -70, 70) + float(np.asarray(g('knee' + s)).ravel()[0]) * -m) @ np.array([0, 1.0, 0])
            down = at - hip
            fwd = pole - unit(down) * (pole @ unit(down))
            up, lo = reach(hip, at, THIGH, SHIN, -fwd)
            # The knee folds back while an elbow folds forward, so the frames turn half around.
            flip = rotation((0, 0, 1), 180)
            up, lo = up @ flip, lo @ flip
            if w > 0:
                up, lo, foot = blend(up, up_a, w), blend(lo, lo_a, w), blend(foot, ft_a, w)
        else:
            up, lo, foot = up_a, lo_a, ft_a
        put('thigh' + s, up)
        put('shin' + s, lo)
        put('foot' + s, foot)
        put('toe' + s, foot @ rotation((1, 0, 0), float(np.asarray(g('toe' + s)).ravel()[0])))
    put('ram', rest('ram'))
    i = put('ramhead', rest('ramhead'))
    P[i] -= R[i][:, 2] * float(np.asarray(g('ramhead')).ravel()[0])
    put('ramvent', rest('ramvent') @ euler(y=float(np.asarray(g('ramvent')).ravel()[0])))
    helpers(P, R)
    return P, R


def twist_of(q):
    """Rotation about local z inside q, in degrees."""
    t = np.degrees(np.arctan2(q[1, 0] - q[0, 1], q[0, 0] + q[1, 1]))
    return t


LUG = 0.145
OUTSIDE = [(0.118, 0.131, 0.131, 0.132, 0, 0), (0.150, 0.130, 0.131, 0.132, 0.135, 0.131), (0.190, 0.124, 0.126, 0.127, 0.131, 0.131), (0.240, 0.114, 0.116, 0.112, 0.122, 0.122), (0.290, 0.103, 0.107, 0.104, 0.113, 0.113),
           (0.340, 0, 0, 0.100, 0.104, 0.103)]
STEEL = np.array([(x * np.cos(np.radians(i * 30 - 30)), x * np.sin(np.radians(i * 30 - 30)), -down) for down, *r in OUTSIDE for i, x in enumerate(r) if x])


def hinge(q, side):
    """The hip plate for a thigh turned by `q`: its own turn, and how far its lug leaves the drum. The game does the same in `hinge` in rig.ts, which explains it."""
    def smooth(a, b, x):
        t = np.clip((x - a) / (b - a), 0, 1)
        return t * t * (3 - 2 * t)
    out = min(1, max(0, -q[0, 2] * side))
    m = smooth(0.5, 0.8, out)
    ahead = (0.38 + 0.62 * smooth(0, 0.3, out)) * np.arctan2(-q[1, 2], q[2, 2]) * (1 - out ** 4)
    turn = rotation((1, 0, 0), np.degrees(ahead)) @ rotation((0, -1, 0), 1.25 * side * np.degrees(np.arcsin(out)))
    turn = turn @ half_turn(turn.T @ q, m)
    lug = np.array([side * LUG, 0, 0])
    at = lug * (1 - m) + q @ lug * m
    p = ((STEEL * (side, 1, 1)) @ q.T - at) @ turn
    wide, deep = np.abs(p[:, 1]), -p[:, 2]
    face = -0.009 - 0.27 * np.maximum(0, wide - 0.028) - 0.12 * np.maximum(0, deep - 0.115)
    off = (p[:, 0] * side - face + 0.002) * (1 - smooth(0.07, 0.11, wide)) * smooth(-0.05, -0.02, deep) * (1 - smooth(0.2, 0.24, deep))
    return turn, turn.T @ at - lug + (side * max(0, off.max()), 0, 0)


def wring(a):
    """Turn of a wrist for the forearm to share, as in rig.ts. Beyond 120 degrees it goes back to none at half a turn."""
    return a if abs(a) < 120 else np.sign(a) * (180 - abs(a)) * 2


def helpers(P, R):
    """Bones that follow others. The game computes them the same way."""
    for s in 'RL':
        def local(n):
            i = INDEX[n]
            return sk.LOCAL_ROT[i].T @ R[sk.PARENT[i]].T @ R[i]

        def put(n, rot):
            i = INDEX[n]
            p = sk.PARENT[i]
            P[i], R[i] = P[p] + R[p] @ sk.LOCAL_POS[i], R[p] @ sk.LOCAL_ROT[i] @ rot
        arm = local('upperarm' + s)
        t = twist_of(arm)
        put('armtwist' + s, euler(z=-0.65 * t))
        put('pauldron' + s, half_turn(arm @ euler(z=-t), 0.55))
        put('foretwist' + s, euler(z=0.62 * wring(twist_of(local('hand' + s)))))
        put('knee' + s, half_turn(local('shin' + s), 0.5))
        i = INDEX['skirt' + s]
        q, slid = hinge(local('thigh' + s), sk.SIDES[s])
        put('skirt' + s, q)
        P[i] = P[i] + R[i] @ slid / sk.SIZE


HELPERS = [n + s for s in 'RL' for n in ('armtwist', 'pauldron', 'foretwist', 'knee', 'skirt')]


class Clip:
    """Controls over time. `frames` is a list of control dictionaries."""

    def __init__(self, name, length, fps=30, loop=False, speed=(0, 0), marks=None):
        self.name, self.length, self.fps, self.loop = name, length, fps, loop
        self.count = int(round(length * fps)) + 1
        self.t = np.linspace(0, length, self.count)
        self.speed = speed              # Metres per second over the ground, for loops.
        self.marks = marks or {}
        self.data = {}

    def key(self, control, keys, delay=0.0):
        """Keys as (time, value). Later calls for the same control replace it."""
        self.data[control] = curve([(k[0] + delay, *k[1:]) for k in keys], self.t, self.length if self.loop else 0)
        return self

    def set(self, **values):
        for k, v in values.items():
            v = np.asarray(v, float)
            self.data[k] = np.repeat(np.atleast_1d(v)[None], self.count, 0) if v.ndim < 2 else v
        return self

    def plus(self, control, values):
        base = self.data.get(control)
        if base is None:
            base = np.repeat(np.atleast_1d(np.asarray(DEFAULT[control], float))[None], self.count, 0)
        self.data[control] = base + values
        return self

    def lag(self, control, frequency, damping=0.6):
        self.data[control] = follow(self.data[control], 1 / self.fps, frequency, damping, self.loop)
        return self

    def controls(self, i):
        c = {}
        for k, v in self.data.items():
            c[k] = v[i] if isinstance(v, np.ndarray) else v(i)
        return c

    def solve(self):
        if not hasattr(self, 'P'):
            out = [pose(self.controls(i)) for i in range(self.count)]
            self.P, self.R = np.array([o[0] for o in out]), np.array([o[1] for o in out])
        return self.P, self.R

    def local(self):
        """Joint rotations relative to the parent (T, bones, 3, 3), and joint places."""
        P, R = self.solve()
        L, M = np.empty_like(R), np.empty_like(P)
        for i, p in enumerate(sk.PARENT):
            L[:, i] = R[:, i] if p < 0 else np.einsum('tji,tjk->tik', R[:, p], R[:, i])
            M[:, i] = P[:, i] if p < 0 else np.einsum('tji,tj->ti', R[:, p], P[:, i] - P[:, p])
        return L, M


def ground(clip, keep=()):
    """Lifts frames in which part of the body would sink into the floor."""
    P, R = clip.solve()
    reachy = {'head': (0.135, (0, 0, 0.09)), 'chest': (0.135, (0, 0, 0.06)), 'pelvis': (0.118, (0, 0, -0.02)), 'shinR': (0.062, (0, 0, 0)), 'shinL': (0.062, (0, 0, 0)),
              'forearmR': (0.05, (0, 0, 0)), 'forearmL': (0.07, (0, 0, 0)), 'handR': (0.035, (0, 0, -0.05)), 'ramhead': (0.09, (0, 0, -0.03)),
              'footR': (0.045, (0, -0.05, -0.05)), 'footL': (0.045, (0, -0.05, -0.05)), 'toeR': (0.034, (0, 0.05, 0)), 'toeL': (0.034, (0, 0.05, 0)),
              'pauldronR': (0.09, (0, 0, 0)), 'pauldronL': (0.10, (0, 0, 0))}
    lift = np.zeros(clip.count)
    for n, (r, o) in reachy.items():
        i = INDEX[n]
        z = P[:, i, 2] + np.einsum('tj,j->t', R[:, i, 2, :], np.asarray(o, float)) - r
        lift = np.maximum(lift, -z)
    # Smooth over time, never below what is needed.
    k = np.array([1, 2, 3, 2, 1], float)
    pad = np.pad(lift, 2, 'edge')
    lift = np.maximum(lift, np.convolve(pad, k / k.sum(), 'valid'))
    clip.P = P + lift[:, None, None] * np.array([0, 0, 1.0])
    return clip
