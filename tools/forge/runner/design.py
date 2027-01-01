"""What both armours share: parts, materials, the undersuit and the hands.

Modelling frames: the torso and head use x right, y forward, z up. Limbs use x outward from the
body (the back of the hand), y forward (the thumb), z from the joint toward the fingers or toes.
"""
import numpy as np
from sdf import *
import sdf
import skeleton as sk

SUIT, TEAM, METAL, IRON, RUBBER, GLASS, SLATE, LAMP = range(8)


class Part:
    def __init__(self, name, bone, shape, mat, box, h=0.0025, glow=None):
        self.name, self.bone, self.shape, self.mat, self.h, self.glow = name, bone, shape, mat, h, glow
        self.lo, self.hi = np.array(box[0], F), np.array(box[1], F)


class Body:
    """Collects parts for one pose of the skeleton."""

    def __init__(self, pose=None, offset=(0, 0, 0)):
        self.pos, self.rot = sk.solve(pose, offset)
        self.parts = []

    def frame(self, bone):
        i = sk.INDEX[bone]
        o, r = self.pos[i], self.rot[i]
        side = 1 if bone.endswith('R') else -1
        limb = bone[-1] in 'RL' and not bone.startswith(('clavicle', 'foot', 'toe')) or bone.startswith('ram')
        if limb:
            return Frame(o, r[:, 0] * side, r[:, 1], -r[:, 2])
        if bone.startswith(('foot', 'toe')):
            return Frame(o, r[:, 0] * side, r[:, 1], r[:, 2])
        return Frame(o, r[:, 0], r[:, 1], r[:, 2])

    def add(self, name, bone, shape, mat, box, h=0.0025, glow=None):
        """glow gives the light of a part from 0 to 1, for lenses and lamps."""
        self.parts.append(Part(name, bone, shape, mat, box, h, glow))

    def dark(self, area):
        """The last part wears the dark coat where area < 0."""
        frame = self.parts[-1].bone and self.frame(self.parts[-1].bone)
        self.parts[-1].zone = lambda p: np.clip(F(0.5) - area(frame.local(p)) / F(0.0008), 0, 1)


def bolts(surface, starts, direction):
    """Places for flush bolts on a surface, found by walking inward from rough starts."""
    f = shape(surface)
    return [on_surface(f, v, direction(v) if callable(direction) else direction) for v in starts]


def reframe(outer, inner, s):
    """Shape `s` given in frame `inner`, expressed in frame `outer`."""
    return shape(lambda p: s(inner.local(outer.world(p))))


def rot2(p, deg):
    a = np.radians(deg)
    c, s = F(np.cos(a)), F(np.sin(a))
    x, y = p[0], p[1]
    return np.stack([c * x + s * y, c * y - s * x, p[2]])


def band_mask(z, lo, hi, soft):
    """1 between lo and hi with smooth ends."""
    t = np.clip((z - F(lo)) / F(soft), 0, 1) * np.clip((F(hi) - z) / F(soft), 0, 1)
    return t * t * (3 - 2 * t)


# Undersuit -------------------------------------------------------------------

THIGH = loft([(-0.10, -0.004, -0.012, 0.074, 0.084, 0.104, 2.1), (0.0, -0.002, -0.006, 0.086, 0.090, 0.104, 2.1),
              (0.11, 0.003, 0.006, 0.086, 0.094, 0.092, 2.1), (0.22, 0.004, 0.010, 0.076, 0.084, 0.077, 2.1),
              (0.33, 0.0, 0.006, 0.060, 0.064, 0.060, 2.1), (0.42, 0.0, 0.003, 0.052, 0.053, 0.052, 2.1),
              (0.47, 0.0, 0.002, 0.048, 0.047, 0.047, 2.1)], caps=0.03)
SHIN = loft([(-0.05, 0, 0.002, 0.046, 0.046, 0.046, 2.1), (0.02, 0, 0.0, 0.050, 0.049, 0.053, 2.1),
             (0.10, 0.004, -0.010, 0.061, 0.047, 0.076, 2.1), (0.16, 0.003, -0.011, 0.059, 0.044, 0.074, 2.1),
             (0.27, 0, -0.004, 0.045, 0.041, 0.051, 2.1), (0.37, 0, 0, 0.040, 0.040, 0.043, 2.1),
             (0.43, 0, 0, 0.040, 0.040, 0.042, 2.1)], caps=0.02)
UPPER = loft([(-0.045, -0.012, 0.0, 0.048, 0.052, 0.052, 2.1), (0.0, 0.0, 0.0, 0.055, 0.057, 0.055, 2.1),
              (0.07, 0.003, 0.001, 0.052, 0.053, 0.052, 2.1), (0.155, 0.0, 0.003, 0.050, 0.053, 0.051, 2.1),
              (0.25, 0, 0.0, 0.044, 0.044, 0.044, 2.1), (0.325, 0, 0, 0.041, 0.041, 0.041, 2.1)], caps=0.02)
FORE = loft([(-0.04, 0, 0, 0.040, 0.040, 0.042, 2.1), (0.02, 0, 0, 0.045, 0.048, 0.046, 2.1),
             (0.075, 0, 0.002, 0.046, 0.050, 0.046, 2.1), (0.15, 0, 0.001, 0.038, 0.042, 0.040, 2.1),
             (0.23, 0, 0, 0.029, 0.034, 0.033, 2.1), (0.275, 0, 0, 0.026, 0.032, 0.031, 2.1)], caps=0.012)
THORAX = loft([(-0.18, 0, 0.002, 0.112, 0.084, 0.076, 2.3), (-0.08, 0, 0.0, 0.138, 0.106, 0.092, 2.3),
               (0.03, 0, 0.0, 0.160, 0.116, 0.104, 2.3), (0.12, 0, -0.004, 0.164, 0.100, 0.108, 2.3),
               (0.18, 0, -0.008, 0.124, 0.068, 0.090, 2.2), (0.225, 0, -0.008, 0.076, 0.058, 0.066, 2.1)], caps=0.03)
PELVIS = loft([(-0.13, 0, -0.014, 0.050, 0.058, 0.080, 2.3), (-0.06, 0, -0.014, 0.112, 0.082, 0.108, 2.3),
               (0.0, 0, -0.010, 0.128, 0.088, 0.104, 2.3), (0.06, 0, -0.002, 0.116, 0.083, 0.086, 2.3),
               (0.11, 0, 0.0, 0.106, 0.078, 0.076, 2.3)], caps=0.03)
WAIST1 = loft([(-0.085, 0, 0.0, 0.114, 0.083, 0.082, 2.3), (0.0, 0, 0.0, 0.109, 0.081, 0.076, 2.3), (0.070, 0, 0.0, 0.110, 0.084, 0.075, 2.3)], caps=0.02)
WAIST2 = loft([(-0.070, 0, 0.0, 0.109, 0.082, 0.074, 2.3), (0.0, 0, 0.0, 0.114, 0.087, 0.076, 2.3), (0.100, 0, 0.0, 0.126, 0.094, 0.082, 2.3)], caps=0.02)


def undersuit(b, clear=()):
    """Woven suit under the plates. `clear` are shapes in the world that it stays inside of."""
    torso = [(b.frame('spine2').at(WAIST2), 0.02), (b.frame('spine1').at(WAIST1), 0.015), (b.frame('pelvis').at(PELVIS), 0.02)]
    fc = b.frame('chest')
    chest = fc.at(THORAX)
    limbs, legs = [], []
    for s, m in sk.SIDES.items():
        fu, fl, ft, fs = (b.frame(n + s) for n in ('upperarm', 'forearm', 'thigh', 'shin'))
        limbs.append((fc.at(round_cone((0.050 * m, -0.020, 0.215), (0.170 * m, -0.020, 0.186), 0.040, 0.050)), 0.030))

        def arm(p, fu=fu, fl=fl):
            u, l = fu.local(p), fl.local(p)
            d = smin(UPPER(u), FORE(l), 0.025)
            m = band_mask(u[2], 0.215, 0.33, 0.04) * F(0.0035)
            d = d - m * rib(u[2], 0.0135)
            return d - band_mask(u[2], -0.03, 0.075, 0.04) * F(0.004) * rib(u[2] - u[0] * F(0.25), 0.017)

        def leg(p, ft=ft, fs=fs, m=m):
            t, l = ft.local(p), fs.local(p)
            d = smin(THIGH(t), SHIN(l), 0.03)
            # The thighs touch but never grow together, or the suit would hang between them like a web in every step.
            d = smax(d, F(0.0045) - p[0] * F(m) - np.maximum(p[2] - F(0.792), 0) * F(1.4), 0.010)
            # Rings at the back of the knee and across the fold of the hip.
            d = d - band_mask(t[2], 0.335, 0.47, 0.05) * F(0.004) * rib(t[2], 0.0165)
            fold = t[2] - t[1] * F(0.35)
            return d - band_mask(fold, -0.05, 0.055, 0.04) * F(0.0045) * rib(fold, 0.019)
        limbs.append((arm, 0.040))
        legs.append(leg)
    neck = b.frame('neck').at(cylinder((0, 0.0, -0.04), (0, 0.012, 0.10), 0.066))

    def f(p):
        d = chest(p)
        for q, k in torso + limbs:
            d = smin(d, q(p), k)
        d = smin(smin(d, np.minimum(legs[0](p), legs[1](p)), 0.018), neck(p), 0.04)
        for c in clear:
            d = smax(d, c(p), 0.003)
        return d
    b.add('undersuit', None, shape(f), SUIT, ((-0.95, -0.95, -0.05), (0.95, 0.95, 2.1)), 0.0032)
    frames = [[b.frame(n + s) for n in ('upperarm', 'thigh')] for s in 'RL']

    def rubber(p):
        """1 on the moulded joints of the suit, 0 on its cloth."""
        out = np.zeros(p.shape[1], F)
        for fu, ft in frames:
            u, t = fu.local(p), ft.local(p)
            for x, lo, hi, r in ((u[2], 0.210, 0.335, u), (u[2], -0.040, 0.085, u), (t[2], 0.330, 0.475, t), (t[2] - t[1] * F(0.35), -0.055, 0.060, t)):
                near = np.sqrt(r[0] ** 2 + r[1] ** 2) < 0.12
                out = np.maximum(out, np.where(near, np.clip((np.minimum(x - F(lo), F(hi) - x)) / F(0.0015), -1, 1), -1) * F(0.5) + F(0.5))
        return out
    b.parts[-1].zone = rubber


def neckseal(b, r=0.070):
    def bellows(p):
        q = np.sqrt(p[0] ** 2 + (p[1] - F(0.004) - p[2] * F(0.10)) ** 2)
        return smax((q - F(r)) - F(0.0045) * rib(p[2], 0.0165), np.abs(p[2] - F(0.022)) - F(0.055), 0.004)
    b.add('neckseal', 'neck', shape(bellows), RUBBER, ((-0.10, -0.10, -0.05), (0.10, 0.11, 0.10)), 0.002)


def DETAILED():
    return sdf.DETAIL


def step_(a, b, x):
    t = np.clip((x - F(a)) / F(b - a), 0, 1)
    return t * t * (F(3) - 2 * t)


def hand(b, s):
    fr = b.frame('hand' + s)
    palm = loft([(-0.012, 0, 0, 0.021, 0.029, 0.028, 2.3), (0.020, 0, 0.001, 0.021, 0.034, 0.032, 2.5), (0.060, 0.001, 0.001, 0.0195, 0.042, 0.039, 2.8),
                 (0.092, 0.003, 0.0, 0.0165, 0.041, 0.040, 2.8), (0.106, 0.003, 0, 0.0125, 0.036, 0.036, 2.6)], caps=0.006)
    mound = ellipsoid((0.018, 0.021, 0.036), (-0.010, 0.022, 0.040))
    heel = ellipsoid((0.013, 0.019, 0.034), (-0.012, -0.022, 0.040))
    chains = []

    def jointed(finger, end):
        """A finger of the glove: moulded rings over its joint and a cap on the tip."""
        def f(p):
            d = finger(p) - band_mask(p[2], -0.013, 0.011, 0.003) * F(0.0019) * rib(p[2] + F(0.0002), 0.0060)
            return groove(d, p[2] - F(end), 0.0022, 0.0013)
        return shape(f)
    spec = {'index': (0.0105, 0.0098, 0.0086, 0.043, 0.045), 'middle': (0.0108, 0.0100, 0.0088, 0.047, 0.050), 'ring': (0.0104, 0.0096, 0.0084, 0.041, 0.046)}
    bones = {}
    for f, (r0, r1, r2, l1, l2) in spec.items():
        a, c = b.frame(f + '1' + s), b.frame(f + '2' + s)
        bones[f] = (a, c)
        tip = np.array([-0.010, 0, l2])
        mid = np.array([0.0, 0, l2 * 0.52])
        chains.append((a.at(round_cone((0, 0, 0), (0, 0, l1), r0, r1)), c.at(jointed(round_cone((0, 0, 0), mid, r1, r1 * 0.95).union(round_cone(mid, tip, r1 * 0.95, r2), 0.003), l2 * 0.60))))
    # The little finger rides on the ring finger's bones.
    a, c = bones['ring']
    off = (0, -0.0195, -0.012)
    mv = lambda v: tuple(np.add(v, off))
    chains.append((a.at(round_cone(mv((0, 0, 0)), mv((0, 0, 0.034)), 0.0095, 0.0087)),
                   c.at(round_cone(mv((0, 0, -0.007)), mv((0, 0, 0.014)), 0.0087, 0.0083).union(round_cone(mv((0, 0, 0.014)), mv((-0.008, 0, 0.033)), 0.0083, 0.0075), 0.003))))
    t1, t2 = b.frame('thumb1' + s), b.frame('thumb2' + s)
    thumb = (t1.at(round_cone((0, 0, -0.006), (0, 0, 0.050), 0.0155, 0.0118)), t2.at(jointed(round_cone((0, 0, 0), (0, 0.001, 0.022), 0.0118, 0.0112).union(round_cone((0, 0.001, 0.022), (0, -0.002, 0.040), 0.0112, 0.0095), 0.003), 0.0300)))

    def glove(p):
        w = fr.world(p)
        d = smin(smin(palm(p), mound(p), 0.014), heel(p), 0.012)
        for x, y in chains:
            d = smin(d, smin(x(w), y(w), 0.004), 0.0035)
        d = smin(d, smin(thumb[0](w), thumb[1](w), 0.005), 0.012)
        if not DETAILED():
            return d
        # What a player sees of the own hand: a stitched seam around the ball of the thumb, a pad under the palm and folds at the wrist.
        d = d - band_mask(p[2], -0.026, 0.0055, 0.002) * F(0.0020) * (rib(p[2] - F(0.0055), 0.0085) - F(0.5))
        ring = gusset(p)
        seam = step_(0.0075, 0.0095, p[2])
        d = d + seam * (F(0.0011) * step_(0.0011, 0.0004, np.abs(ring + F(0.0021))) - F(0.0013) * step_(0.0018, 0.0010, np.abs(ring)))
        pad = grip(p)
        return d - F(0.0013) * step_(0.0006, -0.0006, pad) + F(0.0012) * step_(0.0009, 0.0003, np.abs(pad - F(0.0010)))
    b.add('glove' + s, 'hand' + s, shape(glove), SUIT, ((-0.09, -0.08, -0.03), (0.05, 0.11, 0.23)), 0.0014)

    def gusset(p):
        """The seam runs around the ball of the thumb."""
        return np.sqrt((p[1] - F(0.026)) ** 2 + (p[2] - F(0.036)) ** 2) - F(0.0290)
    heel_pad = Outline([(-0.037, 0.020, 0.006), (-0.012, 0.020, 0.006), (-0.010, 0.066, 0.006), (-0.037, 0.078, 0.006)])
    thumb_pad = Outline([(0.012, 0.026, 0.006), (0.040, 0.024, 0.006), (0.044, 0.044, 0.006), (0.012, 0.052, 0.006)])

    def grip(p):
        return np.maximum(np.minimum(heel_pad(p[1], p[2]), thumb_pad(p[1], p[2])), p[0] + F(0.004))

    def gum(w):
        """Rubber on the joints, the pads and the tips that grip. Cloth between them."""
        p = fr.local(w)
        near = lambda a, z0: np.where(np.sqrt(a[0] ** 2 + a[1] ** 2) < F(0.021), np.maximum(F(0.012) - np.abs(a[2] - F(-0.001)), a[2] - F(z0)), F(-1))
        out = np.maximum(near(t2.local(w), 0.0300), F(-1))
        for a, c in bones.values():
            out = np.maximum(out, near(c.local(w), 0.026))
        out = np.maximum(np.maximum(out, -grip(p)), F(0.0055) - p[2])
        return np.clip(out / F(0.0012) * F(0.5) + F(0.5), 0, 1)
    b.parts[-1].zone = gum
    b.parts[-1].stitch = gusset

    back = Outline([(-0.034, 0.006, 0.006), (0.030, 0.004, 0.006), (0.041, 0.050, 0.008), (0.038, 0.084, 0.006), (0.010, 0.096, 0.008), (-0.036, 0.083, 0.006), (-0.043, 0.044, 0.008)])
    face = hull((0, 0, 0), [(90, 0, 0.0285), (30, 0, 0.0475), (150, 0, 0.0475), (62, 0, 0.0385), (118, 0, 0.0385), (90, -30, 0.024), (90, 24, 0.0560)], edge=0.004, both=False)

    def cap(p):
        s_ = np.maximum(face(p), palm(p) - F(0.016))
        d = bevel(s_, np.maximum(back(p[1], p[2]), F(0.004) - p[0]), 0.0008, 0.0035)
        d = groove(d, p[2] - F(0.060) - np.abs(p[1]) * F(0.3), 0.0035, 0.003)
        return smax(d, -(palm(p) - F(0.0005)), 0.0005)
    b.add('handplate' + s, 'hand' + s, shape(cap), SLATE, ((-0.01, -0.06, -0.01), (0.045, 0.06, 0.11)), 0.0012)
    for f, (r0, r1, r2, l1, l2) in spec.items():
        def pad(p, r=r0, l=l1):
            d = round_cone((0, 0, 0.004), (0, 0, l - 0.004), r + 0.0028, r + 0.0018)(p)
            return smax(smax(d, F(0.0035) - p[0], 0.001), np.abs(p[2] - F(l * 0.53)) - F(l * 0.36), 0.0012)
        b.add('knuckle_' + f + s, f + '1' + s, shape(pad), SLATE, ((-0.005, -0.02, -0.005), (0.02, 0.02, 0.06)), 0.001)
        b.add('knuckle_' + f + '2' + s, f + '2' + s, shape(lambda p, pad=pad, r=r1, l=l2 * 0.62: pad(p, r, l)), SLATE, ((-0.005, -0.02, -0.005), (0.02, 0.02, 0.05)), 0.001)
    for bone, r, l in (('thumb1', 0.0145, 0.052), ('thumb2', 0.0118, 0.030)):
        # From the own eye the thumb shows its side, so its pads reach around to there. Between them the joint stays free.
        b.add('knuckle_' + bone + s, bone + s, shape(lambda p, r=r, l=l: smax(smax(round_cone((0, 0, 0.004), (0, 0, l - 0.004), r + 0.0034, r + 0.0006)(p), F(-0.0035) - p[0], 0.0015), np.abs(p[2] - F(l * 0.52)) - F(l * 0.33), 0.0022)),
              SLATE, ((-0.012, -0.025, -0.005), (0.025, 0.025, 0.06)), 0.001)
