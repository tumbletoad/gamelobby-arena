"""Skin weights, computed from the anatomy instead of painted."""
import numpy as np
import design as D
import skeleton as sk
from sdf import evaluate

F = np.float32


def step(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


class Weights:
    def __init__(self, n):
        self.w = np.zeros((n, len(sk.NAMES)))

    def add(self, bone, w):
        self.w[:, sk.INDEX[bone]] += w

    def chain(self, share, x, bones, joints):
        """Spread `share` over bones that follow each other. joints = (centre, half width) between them."""
        rest = np.array(share, float)
        for bone, (c, h) in zip(bones, joints):
            s = step(x, c - h, c + h)
            self.add(bone, rest * (1 - s))
            rest = rest * s
        self.add(bones[-1], rest)


def torso(w, p, share):
    side = np.abs(p[0])
    blade = step(side, 0.055, 0.150) * step(p[2], 1.335, 1.430) * 0.75
    for s, m in sk.SIDES.items():
        w.add('clavicle' + s, share * blade * (p[0] * m > 0))
    w.chain(share * (1 - blade), p[2], ['pelvis', 'spine1', 'spine2', 'chest', 'neck'], [(1.047, 0.045), (1.150, 0.045), (1.260, 0.045), (1.505, 0.035)])


# Height of the seam between the legs, and the distances from it at which the skin starts and stops to give way.
SEAM, LOOSE = 0.790, (-0.060, 0.160)


def undersuit(p, b):
    n = p.shape[1]
    w = Weights(n)
    left = np.ones(n)
    for s in 'RL':
        fu, fl = b.frame('upperarm' + s).local(p.astype(F)), b.frame('forearm' + s).local(p.astype(F))
        m = sk.SIDES[s]
        # The share fades with the distance from the arm, so the armpit stretches over a hand's width instead of at one seam.
        # Below the armpit the sleeve stands a finger off the arm and still belongs to it alone. The own arms stand far from their trunk, so a hundredth of it would tear them.
        reach = 0.006 + 0.014 * step(fu[2], 0.110, 0.150)
        near = step(-np.minimum(evaluate(D.UPPER, fu), evaluate(D.FORE, fl)), -0.055, -reach) * step(p[0] * m, 0.085, 0.125)
        share = near * step(fu[2] + np.abs(fu[1]) * 0.15, -0.060, 0.055)
        # Above the elbow the sleeve follows the arm bone, near the shoulder without its twist.
        elbow = fu[2] + fu[1] * 0.12
        w.chain(share, elbow, ['armtwist' + s, 'upperarm' + s, 'forearm' + s], [(0.105, 0.075), (0.288, 0.036)])
        fore = w.w[:, sk.INDEX['forearm' + s]].copy()
        t = step(fl[2], 0.055, 0.165)
        w.w[:, sk.INDEX['forearm' + s]] = fore * (1 - t)
        w.w[:, sk.INDEX['foretwist' + s]] = fore * t
        left -= share
        ft, fs = b.frame('thigh' + s).local(p.astype(F)), b.frame('shin' + s).local(p.astype(F))
        d = np.minimum(evaluate(D.THIGH, ft), evaluate(D.SHIN, fs))
        inside = (p[0] * m > 0) & (p[2] < 1.02)
        # Outside, the fold runs right below the hip. Toward the crotch it lies lower and is wider, because the skin has further to go there.
        inner = np.clip(-ft[0], 0, 0.09)
        # Behind, it has a hand's width more: in a deep crouch the seat is where the skin gets the longest.
        behind = np.clip(-ft[1] - 0.02, 0, 0.09)
        share = np.where(inside, step(ft[2] - ft[1] * 0.10, -0.050 + inner * 0.9 - behind * 0.25, 0.052 + inner * 1.6 + behind * 0.75) * step(-d, -0.05, -0.02), 0)
        # The strip between the legs stays with the hips, and the skin gives way to the thigh over a hand's width from there.
        share = share * step(p[0] * m + np.maximum(SEAM - p[2], 0), LOOSE[0], LOOSE[1])
        w.chain(share, ft[2] + ft[1] * 0.10, ['thigh' + s, 'shin' + s], [(0.425, 0.042)])
        ankle = w.w[:, sk.INDEX['shin' + s]].copy()
        t = step(fs[2], 0.375, 0.415)
        w.w[:, sk.INDEX['shin' + s]] = ankle * (1 - t)
        w.w[:, sk.INDEX['foot' + s]] += ankle * t
        left -= share
    torso(w, p, np.clip(left, 0, 1))
    return w.w


def glove(p, b, s):
    q = p.astype(F)
    w = Weights(p.shape[1])
    h = b.frame('hand' + s).local(q)
    cost, locals_ = [], []
    for f, r in (('index', 0.0105), ('middle', 0.0108), ('ring', 0.0104), ('little', 0.0095), ('thumb', 0.0150)):
        bone = 'ring' if f == 'little' else f
        a, c = b.frame(bone + '1' + s).local(q), b.frame(bone + '2' + s).local(q)
        oy, oz, l1 = (-0.0195, -0.012, 0.034) if f == 'little' else (0, 0, {'index': 0.043, 'middle': 0.047, 'ring': 0.041, 'thumb': 0.050}[f])
        za = np.clip(a[2] - oz, 0, l1)
        d1 = np.sqrt(a[0] ** 2 + (a[1] - oy) ** 2 + (a[2] - oz - za) ** 2) - r
        zc = np.clip(c[2] - oz, 0, 0.045)
        d2 = np.sqrt((c[0] + zc * 0.12) ** 2 + (c[1] - oy) ** 2 + (c[2] - oz - zc) ** 2) - r * 0.95
        cost.append(np.minimum(d1, d2))
        locals_.append((bone, a[2] - oz, c[2] - oz))
    cost = np.array(cost)
    m = np.exp(-(cost - cost.min(0)) / 0.0035)
    m /= m.sum(0)
    for k, (bone, z1, z2) in enumerate(locals_):
        lo, hi = (-0.012, 0.016) if bone == 'thumb' else (-0.014, 0.010)
        grip = m[k] * step(z1, lo, hi)
        t = step(z2, -0.010, 0.009)
        w.add(bone + '1' + s, grip * (1 - t))
        w.add(bone + '2' + s, grip * t)
    rest = np.clip(1 - w.w.sum(1), 0, 1)
    # The cuff turns with the forearm.
    c = step(h[2], -0.012, 0.012)
    w.add('hand' + s, rest * c)
    w.add('foretwist' + s, rest * (1 - c))
    return w.w


def boot(p, b, s):
    w = Weights(p.shape[1])
    f = b.frame('foot' + s).local(p.astype(F))
    w.chain(np.ones(p.shape[1]), f[1], ['foot' + s, 'toe' + s], [(0.130, 0.024)])
    return w.w


def bellows(p):
    w = Weights(p.shape[1])
    w.chain(np.ones(p.shape[1]), p[2], ['pelvis', 'spine1', 'spine2', 'chest'], [(1.037, 0.040), (1.140, 0.040), (1.225, 0.040)])
    return w.w


def neckseal(p):
    w = Weights(p.shape[1])
    w.chain(np.ones(p.shape[1]), p[2], ['chest', 'neck', 'head'], [(1.488, 0.016), (1.550, 0.018)])
    return w.w


def bends(a, b):
    """True for edges of the suit between the legs and across the groin that are too long to follow a wide step. a and b are their ends."""
    m, far = (a + b) / 2, np.linalg.norm(a - b, axis=1)
    return (far > 0.022) & (np.abs(m[:, 0]) < 0.15) & (m[:, 2] > 0.66) & (m[:, 2] < 0.94)


def folds(arm):
    """True for edges of a sleeve that run too far along the arm to follow the turn of the elbow, see undersuit()."""
    def long(a, b):
        a, b = ((lambda q: q[2] + q[1] * 0.12)(arm.local(x.T.astype(F))) for x in (a, b))
        return (np.abs(a - b) > 0.012) & (np.abs((a + b) / 2 - 0.288) < 0.040)
    return long


def shape_up(v, n, joints, weights, pose=None, offset=(0, 0, 0)):
    """Moves modelled points and normals to the finished proportions, see BUILD in skeleton.py."""
    P0, R = sk.solve(pose, offset)
    P1, _ = sk.solve(pose, offset, sk.LOCAL_POS)
    A = np.einsum('bij,bj,bkj->bik', R, sk.SCALE, R)
    B = np.einsum('bij,bj,bkj->bik', R, 1 / sk.SCALE, R)
    T = P1 - np.einsum('bij,bj->bi', A, P0)
    j = joints.astype(int)
    out = np.einsum('nk,nkij,nj->ni', weights, A[j], v) + np.einsum('nk,nki->ni', weights, T[j])
    if n is None:
        return out
    m = np.einsum('nk,nkij,nj->ni', weights, B[j], n)
    return out, m / np.linalg.norm(m, axis=1)[:, None]


def posed(o, P, R):
    """Points and normals of a finished part in a pose given by bone places and frames."""
    M = np.einsum('bij,bkj->bik', R, sk.REST_ROT)
    T = P - np.einsum('bij,bj->bi', M, sk.REST_POS)
    j = o['joints'].astype(int)
    m = np.einsum('nk,nkij->nij', o['weights'], M[j])
    n = np.einsum('nij,nj->ni', m, o['n'])
    return np.einsum('nij,nj->ni', m, o['v']) + np.einsum('nk,nki->ni', o['weights'], T[j]), n / np.linalg.norm(n, axis=1)[:, None]


def weigh(name, bone, v, b):
    """Up to four bones per vertex. Plates belong to one bone."""
    p = np.asarray(v, float).T
    if name == 'undersuit':
        w = undersuit(p, b)
    elif name.startswith('glove'):
        w = glove(p, b, name[-1])
    elif name.startswith(('boot', 'sole')):
        w = boot(p, b, name[-1])
    elif name == 'bellows':
        w = bellows(p)
    elif name == 'neckseal':
        w = neckseal(p)
    else:
        if name.startswith('wristring'):
            bone = 'foretwist' + name[-1]
        w = np.zeros((p.shape[1], len(sk.NAMES)))
        w[:, sk.INDEX[bone]] = 1
    order = np.argsort(-w, 1)[:, :4]
    top = np.take_along_axis(w, order, 1)
    top[top < 0.004] = 0
    top /= top.sum(1)[:, None]
    return order.astype(np.uint8), top.astype(np.float32)
