"""The armour every player wears: compact and massive, forged in heavy blocks. The helmet sits low behind a high collar."""
from design import *

RING = [0, 45, 90, 135, 180, 225, 270, 315]        # Sides of a limb: 0 outward, 90 ahead, 180 inward, 270 behind.
TRUNK = [0, 50, 90, 130, 180, 230, 270, 310]       # Sides of the trunk, the same on the left and the right.


def trunk(rows, **k):
    """Rows of (z, side, front corner, front, back corner, back)."""
    return facet(TRUNK, [(z, s, f, a, f, s, c, r, c) for z, s, f, a, c, r in rows], **k)


def pocket(d, area, x, depth, pitch=0.0125):
    """A milled pocket with a dark floor. Two flutes run along it, they only exist in the textures."""
    d = sink(d, area, depth, 0.0008, 0.25)
    if DETAILED():
        t = np.abs(np.abs(x) - F(pitch * 0.5)) - F(0.0021)
        d = smax(d, -np.maximum(np.maximum(t, area + F(0.0065)), -(d + F(0.0026))), 0.0006)
    return d


def sewn(d, across, along, pitch=0.0105):
    """A row of stitches along the line across = 0. Each one lies in the cloth and swells a little, so it reads as thread."""
    if not DETAILED():
        return d
    u = (along / F(pitch) - np.floor(along / F(pitch)) - F(0.5)) * F(pitch)
    r = np.sqrt((across / F(0.0013)) ** 2 + (u / F(0.0036)) ** 2) - 1
    return d - np.clip(-r, 0, 1).astype(F) * F(0.0013) + np.maximum(F(0.0026) - np.abs(across), 0) * F(0.35)


# Helmet ------------------------------------------------------------------------------------------

# Few and large faces, like a block that came out of a die: a low, flat crown with one broad chamfer all around it, a brow slab, a broad jaw with a blunt front.
HEAD = hull((0, 0, 0.085), [(0, 6, 0.124), (0, 90, 0.088), (0, 54, 0.1085), (180, 46, 0.117), (180, 2, 0.120), (90, 7, 0.097), (90, 46, 0.1045), (46, 6, 0.119), (138, 4, 0.117), (0, -8, 0.1176), (44, -12, 0.1231),
                            (90, -10, 0.1030), (0, -50, 0.1485), (50, -46, 0.1555), (90, -50, 0.1385), (180, -36, 0.120)], curve=0.0075)
TEMPLE = Outline([(-0.048, 0.064, 0.004), (-0.082, 0.052, 0.004), (-0.104, 0.060, 0.004), (-0.104, 0.112, 0.004), (-0.088, 0.128, 0.004), (-0.046, 0.128, 0.004)])
SIGHT = 0.110                                       # Radius of the cylinder on which the sight is drawn.
# The cut for the lens. It runs on under the brow and the cheeks, so no edge of it shows.
SLOT = Outline([(0, 0.106), (0.050, 0.107), (0.128, 0.117, 0.004), (0.143, 0.098, 0.004), (0.122, 0.076, 0.004), (0.052, 0.057), (0.026, 0.050),
                (-0.026, 0.050), (-0.052, 0.057), (-0.122, 0.076, 0.004), (-0.143, 0.098, 0.004), (-0.128, 0.117, 0.004), (-0.050, 0.107)])
BROW = Outline([(0.20, 0.088), (0.0, 0.1165), (-0.020, 0.106, 0.004), (-0.040, 0.050, 0.004), (-0.084, 0.036, 0.004), (-0.20, 0.056), (-0.20, 0.30), (0.20, 0.30)])
GUARDED = 0.012                                     # Height of the guard on the chin.
JAW = Outline([(0.20, 0.040), (0.105, 0.0555), (0.030, 0.076), (-0.004, 0.086), (-0.028, 0.044), (-0.028, 0.004), (0.010, -0.040), (0.055, -0.10), (0.20, -0.10)])


# The sight glass lies off the middle, before the eye that aims. Place along the face and upward, half its width and height.
LENS = (0.0310, 0.0752, 0.0470, 0.0130)
PORT = Outline([(-0.0160, 0.0715, 0.002), (-0.0020, 0.0592, 0.002), (0.0580, 0.0662, 0.002), (0.0780, 0.0795, 0.002), (0.0680, 0.0915, 0.002), (0.0050, 0.0846, 0.002)])
# What must stay open in front of the glass.
WINDOW = PORT
FLUTE = Outline([(-0.0960, 0.0880, 0.003), (-0.0430, 0.0790, 0.003), (-0.0360, 0.0725, 0.003), (-0.0430, 0.0672, 0.003), (-0.0960, 0.0762, 0.003)])


def across(p):
    """Along the face from ear to ear, in metres on the cylinder of the sight."""
    return np.arctan2(p[0], p[1]) * F(SIGHT)


def sight_(p):
    """The curve on which plate and lens lie. It leans forward a little toward the top, so it mirrors the ground and not the sky."""
    y = p[1] - (p[2] - F(0.080)) * F(0.20)
    return (((np.abs(p[0]) / F(0.0865)) ** 3 + (np.abs(y) / F(0.1110)) ** 3) ** F(1 / 3) - 1) * F(0.098)


def optic(b, line):
    """A plate of dark ceramic from temple to temple with one port. The glass is thick and domed and lies deep behind a bevelled ring."""
    whole = wrap(line.grow(0.004), SIGHT)
    port = lambda p: PORT(across(p), p[2])

    def plate(p):
        d = sight_(p) + F(0.0080)
        o = np.maximum(port(p), F(0.03) - p[1])
        s = smax(d, whole(p), 0.0015)
        s = raise_(s, o - F(0.0052), 0.0032, 0.0006, 0.6)
        s = pocket(s, np.maximum(FLUTE(across(p), p[2]), F(0.03) - p[1]), p[2] - F(0.0735) - np.abs(across(p)) * F(0.165), 0.0045, 0.0070)
        s = bevel(s, -o, 0.0006, 0.0030)
        return smax(s, -(d + F(0.018)), 0.001)
    b.add('sightplate', 'head', shape(plate), SLATE, ((-0.13, -0.05, 0.02), (0.13, 0.14, 0.15)), 0.0012)
    b.dark(lambda p: F(-1) + 0 * p[0])
    b.parts[-1].ring = lambda p: np.where(p[1] > 0.03, port(p), F(1))

    def lens(p):
        o = np.maximum(port(p), F(0.03) - p[1])
        t_ = 1 - np.clip(-o / F(0.014), 0, 1)
        d = sight_(p) + F(0.0215) - F(0.0045) * (1 - t_ * t_)
        return smax(smax(d, o - F(0.0015), 0.0005), -(sight_(p) + F(0.0265)), 0.0005)
    b.add('optic', 'head', shape(lens), GLASS, ((-0.13, 0.0, 0.03), (0.13, 0.14, 0.13)), 0.0011)


def helmet(b):
    slot = wrap(SLOT, SIGHT)

    def core(p):
        s = HEAD(p)
        d = smax(s, -np.maximum(slot(p) - F(0.002), -(s + F(0.046))), 0.001)
        nape = np.where(p[1] < 0.03, F(-0.018) - p[2] - p[1] * F(0.30), F(-0.050) - p[2])
        d = bevel(d, nape, 0.001, 0.004)
        for z in (0.030, 0.004):
            d = groove(d, np.where(p[1] < -0.05, p[2] - F(z), F(1)), 0.007, 0.006, 0.0015)
        # The hollow for the neck.
        return smax(d, -np.maximum(np.sqrt(p[0] ** 2 + (p[1] + F(0.004)) ** 2) - F(0.076), p[2] - F(0.02)), 0.003)
    b.add('helmet', 'head', shape(core), SLATE, ((-0.13, -0.15, -0.08), (0.13, 0.16, 0.22)), 0.0016)

    # The cap is a second pressing behind the brow slab. The joint runs over the crown into the pockets at the temples.
    joint = lambda p: np.where((p[2] > 0.126) & (np.abs(p[0]) > 0.034), p[1] + F(0.030) + np.maximum(F(0.150) - p[2], 0) * F(0.70), F(1))
    caps = bolts(lambda p: HEAD(p) - F(0.0125), [(m * 0.047, -0.050, 0.30) for m in (1, -1)], (0, 0, -1))

    # The lower edge falls toward the middle, so the runner looks stern and the sight lies in its shadow.
    frown = lambda p: np.where(p[1] > 0, np.maximum(F(0.090) - np.abs(p[0]), 0) * F(0.115), F(0))

    def brow(p):
        # The brow is a slab of its own that lies over the crown, from temple to temple.
        o = BROW(p[1], p[2] + frown(p))
        ledge = np.maximum(p[2] + frown(p) - F(0.122) + np.maximum(F(0.10) - p[1], 0) * F(0.10), F(0.040) - p[1])
        ridge = np.maximum(np.abs(p[0]) - F(0.029) - np.maximum(p[1], 0) * F(0.09), np.where(p[1] > 0, F(0.112) - p[2], F(-1)))
        s = raise_(HEAD(p) - F(0.0125), np.minimum(ledge, ridge), 0.0050, 0.0006, 0.9)
        d = bevel(s, o, 0.001, 0.0050)
        # A seam runs along the edge that carries the load, and the hinge of the cheek guards lies in a pocket at the temple.
        d = groove(d, np.where(p[2] < 0.15, o + F(0.0165), F(1)), 0.0040, 0.0035)
        d = sink(d, np.maximum(TEMPLE(p[1], p[2]), F(0.05) - np.abs(p[0])), 0.0045, 0.0008)
        d = groove(d, joint(p), 0.0052, 0.0075)
        for c in caps:
            d = fastener(d, p, c, 0.0072)
        r = np.sqrt((p[1] + F(0.072)) ** 2 + (p[2] - F(0.094)) ** 2)
        d = smin(d, np.maximum(bevel(s + F(0.0012), r - F(0.0155), 0.0006, 0.0025), F(0.05) - np.abs(p[0])), 0.0006)
        d = smax(d, -np.maximum(np.maximum(r - F(0.0065), -(s + F(0.005))), F(0.05) - np.abs(p[0])), 0.0008)
        return smax(d, -(s + F(0.018)), 0.001)
    b.add('brow', 'head', shape(brow), TEAM, ((-0.14, -0.16, 0.02), (0.14, 0.17, 0.23)), 0.0016)
    b.dark(lambda p: np.minimum(np.maximum(TEMPLE(p[1], p[2]) + F(0.0015), F(0.05) - np.abs(p[0])), np.abs(joint(p)) - F(0.0022)))

    def cheek(p):
        """The guard around the jaw: a broad chin block that stands proud, and a cheek plate on either side of it, each on one bolt."""
        s = HEAD(p) - F(0.0095)
        d = bevel(s, JAW(p[1], p[2]), 0.0008, 0.0042)
        d = raise_(d, np.maximum(np.maximum(split(p) + F(0.0046), JAW(p[1], p[2]) + F(0.0050)), F(0.04) - p[1]), 0.0030, 0.0008, 0.9)
        d = groove(d, split(p), 0.0064, 0.0100)
        d = groove(d, np.where((p[1] > 0.04) & (split(p) < 0), p[2] - F(GUARDED), F(1)), 0.0056, 0.0085)
        d = raise_(d, np.maximum(np.maximum(guard(p) + F(0.0030), split(p) + F(0.0055)), JAW(p[1], p[2]) + F(0.0045)), 0.0040, 0.0008, 0.8)
        for c in pins:
            d = fastener(d, p, c, 0.0066)
        return smax(d, -(s + F(0.014)), 0.001)
    # The lower half of the chin is a guard of its own, made of what takes the blows.
    guard = lambda p: np.where((p[1] > 0.04) & (split(p) < 0), p[2] - F(GUARDED), F(1))
    split = lambda p: np.where(p[1] > 0.04, np.abs(p[0]) - F(0.043) - p[2] * F(0.16), F(1))
    pins = [c for m in (1, -1) for c in bolts(lambda p: HEAD(p) - F(0.0095), [(m * 0.3, 0.030, 0.030)], (-m, 0, 0))]
    b.add('cheeks', 'head', shape(cheek), TEAM, ((-0.14, -0.06, -0.10), (0.14, 0.17, 0.11)), 0.0014)
    b.dark(lambda p: np.minimum(np.abs(split(p)) - F(0.0027), guard(p)))
    optic(b, SLOT)
    neckseal(b, 0.074)


# Trunk ---------------------------------------------------------------------------------------------

CHEST = hull((0, 0, 0.07), [(0, 20, 0.152), (0, -26, 0.146), (38, 15, 0.168), (42, -22, 0.164), (90, -13, 0.180), (180, 14, 0.140), (180, -24, 0.136), (140, 4, 0.170),
                            (90, 58, 0.170), (0, 60, 0.152), (180, 60, 0.152)], curve=0.046)


def armhole(p):
    x = np.abs(p[0])
    r = np.sqrt((p[1] + F(0.006)) ** 2 + ((p[2] - F(0.156)) / F(1.12)) ** 2)
    return (r - F(0.074) - np.maximum(x - F(0.150), 0) * F(0.55)) + np.maximum(F(0.148) - x, 0) * F(1.3)


def neckhole(p):
    return np.maximum(np.sqrt(p[0] ** 2 + (p[1] - F(0.002)) ** 2) - F(0.104), F(0.12) - p[2])


FLANK = Outline([(-0.30, -0.090), (-0.060, -0.104), (0.060, -0.104), (0.30, -0.090), (0.30, 0.40), (-0.30, 0.40)])
PLASTRON = Outline([(0.10, 0.30), (0.30, 0.30), (0.30, 0.030), (0.150, 0.004, 0.004), (0.086, -0.030, 0.004), (0.054, -0.030, 0.004), (0.036, 0.034, 0.004),
                    (-0.036, 0.034, 0.004), (-0.054, -0.030, 0.004), (-0.086, -0.030, 0.004), (-0.150, 0.004, 0.004), (-0.30, 0.030), (-0.30, 0.30), (-0.10, 0.30)])
BLADES = Outline([(0.034, 0.30), (0.30, 0.30), (0.30, 0.050), (0.150, 0.010, 0.006), (0.070, -0.060, 0.006), (0.034, -0.060, 0.004)])
KEY = Outline([(-0.029, 0.026, 0.003), (0.029, 0.026, 0.003), (0.052, -0.066, 0.004), (0.034, -0.100, 0.004), (-0.034, -0.100, 0.004), (-0.052, -0.066, 0.004)])
COLLAR = facet(RING, [(0.10, *[0.128] * 8), (0.19, 0.133, 0.133, 0.128, 0.133, 0.133, 0.136, 0.132, 0.136), (0.36, 0.160, 0.156, 0.150, 0.156, 0.160, 0.172, 0.170, 0.172)], curve=0.06, soft=0.05)


def torso(b):
    def cuirass(p):
        s = CHEST(p)
        d = bevel(s, FLANK(p[1], p[2]), 0.001, 0.006)
        d = groove(d, np.where(p[1] > -0.10, p[2] + F(0.050) - np.abs(p[0]) * F(0.22), F(1)), 0.007, 0.006, 0.002)
        d = bevel(bevel(d, -armhole(p), 0.001, 0.005), -neckhole(p), 0.001, 0.004)
        return smax(d, -(s + F(0.016)), 0.002)
    b.add('cuirass', 'chest', shape(cuirass), SLATE, ((-0.24, -0.18, -0.15), (0.24, 0.20, 0.30)), 0.0022)

    def outer(border, front):
        def f(p):
            s = CHEST(p) - F(0.0145)
            o = np.maximum(border(p[0] if front else np.abs(p[0]), p[2]), F(0.015) - p[1] * F(1 if front else -1))
            o = np.maximum(np.maximum(o, -armhole(p) + F(0.010)), -neckhole(p) + F(0.004))
            d = bevel(s, o, 0.001, 0.009)
            # It ends inside the wall of the collar.
            d = np.maximum(d, -np.maximum(COLLAR(p) + F(0.008), F(0.11) - p[2]))
            if front:
                d = groove(d, np.where(p[2] < 0.12, o + F(0.020), F(1)), 0.0040, 0.0035)
                d = raise_(d, np.maximum(np.maximum(split(p) + F(0.0030), F(0.026) - np.abs(p[0])), F(0.05) - p[1]), 0.0042, 0.0008, 0.8)
                d = groove(d, split(p), 0.0060, 0.0080)
                d = sink(d, np.maximum(channel(p[0], p[2]), F(0.05) - p[1]), 0.0075, 0.001)
            else:
                d = raise_(d, o + F(0.022), 0.0035, 0.0008, 1.2)
            for c in holes[front]:
                d = fastener(d, p, c, 0.0085 if front else 0.0075)
            return smax(d, -(s + F(0.018)), 0.001)
        return shape(f)
    face = lambda p: CHEST(p) - F(0.0145)
    split = lambda p: np.where((np.abs(p[0]) > 0.024) & (p[1] > 0.05), p[2] - F(0.078) - np.abs(p[0]) * F(0.26), F(1))
    holes = {True: bolts(face, [(m * 0.052, 0.3, 0.062) for m in (1, -1)], (0, -1, 0)), False: bolts(face, [(m * x, -0.3, z) for m in (1, -1) for x, z in ((0.112, 0.062), (0.056, -0.034))], (0, 1, 0))}
    channel = Outline([(-0.030, 0.30), (0.030, 0.30), (0.030, 0.120, 0.006), (0.019, 0.060, 0.006), (0.019, 0.0), (-0.019, 0.0), (-0.019, 0.060, 0.006), (-0.030, 0.120, 0.006)])
    b.add('plastron', 'chest', outer(PLASTRON, True), TEAM, ((-0.24, -0.01, -0.06), (0.24, 0.21, 0.30)), 0.0022)
    b.dark(lambda p: np.minimum(np.maximum(channel(p[0], p[2]) + F(0.001), F(0.05) - p[1]), np.abs(split(p)) - F(0.0025)))
    b.add('blades', 'chest', outer(BLADES, False), TEAM, ((-0.24, -0.21, -0.09), (0.24, 0.02, 0.30)), 0.0022)
    keyed = extrude(KEY, 'y')

    def key(p):
        s = CHEST(p) - F(0.022)
        d = bevel(s, np.maximum(keyed(p), F(0.05) - p[1]), 0.001, 0.0035)
        d = sink(d, np.maximum(KEY(p[0], p[2]) + F(0.013), F(0.05) - p[1]), 0.0050, 0.0008, 0.4)
        return smax(d, -(s + F(0.030)), 0.001)
    b.add('key', 'chest', shape(key), IRON, ((-0.07, 0.04, -0.12), (0.07, 0.21, 0.05)), 0.0018)
    column = hull((0, -0.120, 0.050), [(180, 10, 0.052), (180, -16, 0.050), (90, 0, 0.030), (135, 0, 0.046), (90, 75, 0.150), (90, -80, 0.150), (0, 0, 0.05)], edge=0.0069)

    def spine(p):
        d = column(p)
        for z in (0.110, 0.060, 0.010, -0.040):
            d = groove(d, p[2] - F(z), 0.008, 0.012, 0.002)
        return d
    b.add('spineblock', 'chest', shape(spine), IRON, ((-0.05, -0.20, -0.14), (0.05, -0.05, 0.24)), 0.0018)

    def collar(p):
        s = COLLAR(p)
        top = F(0.328) + np.clip(-p[1], 0, 0.15) * F(-0.055) - np.maximum(p[1] - F(0.010), 0) * F(1.10)
        d = bevel(s, np.maximum(p[2] - top, F(0.17) - p[2]), 0.002, 0.0105)
        d = groove(d, top - p[2] - F(0.030), 0.0040, 0.0035)
        return bevel(d, -(s + F(0.020)), 0.0015, 0.0045)
    b.add('collar', 'chest', shape(collar), TEAM, ((-0.19, -0.19, 0.14), (0.19, 0.17, 0.37)), 0.0020)

    def lining(p):
        s = COLLAR(p) + F(0.019)
        top = F(0.300) + np.clip(-p[1], 0, 0.15) * F(-0.055) - np.maximum(p[1] - F(0.010), 0) * F(1.10)
        d = smax(smax(s, np.maximum(p[2] - top, F(0.16) - p[2]), 0.004), -(s + F(0.012)), 0.002)
        # Its lip rolls over the inner edge of the collar.
        rim = F(0.328) + np.clip(-p[1], 0, 0.15) * F(-0.055) - np.maximum(p[1] - F(0.010), 0) * F(1.10)
        across, high = COLLAR(p) + F(0.0225), (p[2] - rim) * np.where(p[1] > 0.010, F(0.67), F(1))
        d = smin(d, smax(smax(across - F(0.0015), -(across + F(0.0135)), 0.001), np.maximum(high, F(0.27) - p[2]), 0.002), 0.002)
        d = smin(d, np.sqrt(across ** 2 + high ** 2) - F(0.0080), 0.002)
        # A thick gasket closes the joint between the collar and the chest.
        o = COLLAR(p) + F(0.012)
        ring = smax(smax(o, np.maximum(p[2] - F(0.180), F(0.105) - p[2]), 0.003), -(o + F(0.026)), 0.002)
        return smin(d, ring, 0.004)
    b.add('lining', 'chest', shape(lining), RUBBER, ((-0.18, -0.18, 0.09), (0.18, 0.16, 0.35)), 0.0022)
    waist(b)


LAME2 = trunk([(-0.070, 0.139, 0.136, 0.112, 0.130, 0.106), (0.010, 0.144, 0.142, 0.119, 0.133, 0.109), (0.120, 0.156, 0.153, 0.131, 0.140, 0.117)], curve=0.055, soft=0.05)
LAME1 = trunk([(-0.060, 0.140, 0.136, 0.111, 0.131, 0.107), (0.080, 0.133, 0.130, 0.106, 0.124, 0.100)], curve=0.055, soft=0.05)
BELT = trunk([(0.010, 0.164, 0.157, 0.130, 0.155, 0.133), (0.056, 0.164, 0.157, 0.130, 0.153, 0.129), (0.100, 0.153, 0.147, 0.121, 0.143, 0.118)], curve=0.05, soft=0.02)
HIPS = trunk([(-0.150, 0.080, 0.090, 0.094, 0.110, 0.122), (-0.070, 0.160, 0.142, 0.110, 0.158, 0.138), (0.000, 0.160, 0.148, 0.114, 0.154, 0.131), (0.060, 0.146, 0.140, 0.110, 0.137, 0.114)],
             chamfer=0.007, curve=0.055, soft=0.05)
GROIN = Outline([(-0.3, 0.050), (0.3, 0.050), (0.3, -0.018), (0.128, -0.022, 0.02), (0.060, -0.050, 0.01), (0.034, -0.122, 0.006), (0.022, -0.17), (-0.022, -0.17), (-0.034, -0.122, 0.006),
                 (-0.060, -0.050, 0.01), (-0.128, -0.022, 0.02), (-0.3, -0.018)])
GUARD = Outline([(-0.050, 0.06), (0.050, 0.06), (0.050, -0.030, 0.006), (0.021, -0.092, 0.005), (0.0, -0.104, 0.004), (-0.021, -0.092, 0.005), (-0.050, -0.030, 0.006)])
SEAT = Outline([(-0.3, 0.050), (0.3, 0.050), (0.3, -0.070), (0.110, -0.092, 0.01), (0.050, -0.128, 0.01), (0.022, -0.17), (-0.022, -0.17), (-0.050, -0.128, 0.01),
                (-0.110, -0.092, 0.01), (-0.3, -0.070)])


def waist(b):
    f1, f2 = b.frame('spine1'), b.frame('spine2')

    def bellows(p):
        w = f1.world(p)
        q = f2.local(w)
        s = smin(WAIST1(p), WAIST2(q), 0.015) - F(0.002) - F(0.0055) * rib(p[2], 0.0205)
        # In front it swells between the side plates, in folds that are as deep as a thumb.
        t = p[2] / F(0.040)
        t = np.abs(t - np.floor(t) - F(0.5)) * 2
        crest = np.sqrt(np.maximum(1 - t * t * t, 0)).astype(F)
        belly = smin(LAME1(p), LAME2(q), 0.012) + F(0.0125) - F(0.0125) * crest
        # The folds end in a flat welt on each side, sewn twice.
        welt = smin(LAME1(p), LAME2(q), 0.012) + F(0.0085)
        belly = np.where(np.abs(p[0]) > 0.040, smax(belly, np.abs(p[0]) - F(0.041), 0.002), belly)
        welt = sewn(sewn(welt, np.abs(p[0]) - F(0.0445), p[2]), np.abs(p[0]) - F(0.0510), p[2])
        belly = smin(belly, smax(welt, F(0.0405) - np.abs(p[0]), 0.002), 0.0015)
        belly = smax(belly, np.maximum(np.abs(p[0]) - F(0.066), F(0.03) - p[1]), 0.004)
        return smax(smin(s, belly, 0.004), np.abs(p[2] - F(0.050)) - F(0.105), 0.004)
    b.add('bellows', 'spine1', shape(bellows), RUBBER, ((-0.16, -0.14, -0.07), (0.16, 0.14, 0.17)), 0.002)
    # Upper over lower, so nothing catches on the way down. Their edges fall toward the middle and end in a rolled lip.
    fall = lambda p: np.maximum(p[1] + F(0.02), 0) * F(0.30)
    for name, bone, s_, out, lo, hi in (('lame4', 'spine2', LAME2, 0.0055, 0.032, 0.115), ('lame3', 'spine2', LAME2, -0.0005, -0.022, 0.060), ('lame2', 'spine1', LAME1, 0.0010, 0.014, 0.086), ('lame1', 'spine1', LAME1, -0.0045, -0.055, 0.040)):
        def lame(p, s_=s_, out=out, lo=lo, hi=hi):
            # They lie flat below the blocks of the spine, which slide over them when the trunk turns.
            s = s_(p) - F(min(out, 0.001)) - F(max(out - 0.001, 0)) * np.clip(p[1] / F(0.05) + F(1.2), 0, 1)
            # The upper end slopes inward, so it never comes through the ring that covers it.
            s = s + np.maximum(p[2] - F(hi - 0.030), 0) * F(0.22)
            under = F(lo) - p[2] - fall(p)
            front = np.where(p[1] > 0, F(0.055) - np.abs(p[0]) - np.abs(p[2] - F(0.03)) * F(0.12), F(-1))
            d = bevel(s, np.maximum(np.maximum(under, p[2] - F(hi)), front), 0.0008, 0.0032)
            spine = np.where(p[1] > 0, F(-1), F(0.062) - np.abs(p[0]))
            d = raise_(d, np.maximum(np.maximum(-(under + F(0.0135)), front + F(0.004)), spine), 0.0036, 0.0006, 0.7)
            return smax(d, -(s + F(0.008)), 0.001)
        b.add(name, bone, shape(lame), SLATE, ((-0.18, -0.16, -0.10), (0.18, 0.16, 0.13)), 0.0017)
    for i, (bone, z, h) in enumerate((('spine2', 0.030, 0.030), ('spine1', 0.049, 0.026))):
        back = hull((0, -0.094, z), [(180, 0, 0.040), (180, 40, 0.046), (180, -40, 0.046), (90, 0, 0.040), (135, 0, 0.050), (90, 89, h), (90, -89, h), (0, 0, 0.03)], edge=0.0069)
        b.add(f'lumbar{i + 1}', bone, back, IRON, ((-0.06, -0.16, z - 0.05), (0.06, -0.04, z + 0.05)), 0.0018)

    def belt(p):
        s = BELT(p)
        d = bevel(s, np.maximum(p[2] - F(0.092), F(0.016) - p[2]), 0.0008, 0.0035)
        # Every link is milled hollow between two rails, and the gaps between them open down to the band.
        x = np.abs(p[0])
        gap = np.where(p[1] > 0, x - F(0.098), x - F(0.072))
        link = np.maximum(np.maximum(np.abs(p[2] - F(0.054)) - F(0.0175), F(0.0165) - np.abs(gap)), F(0.066) - x)
        d = sink(d, link, 0.0050, 0.0008, 0.35)
        d = groove(d, gap, 0.0124, 0.0095, 0.0014)
        return smax(d, -(s + F(0.016)), 0.001)
    b.add('belt', 'pelvis', shape(belt), SLATE, ((-0.18, -0.15, 0.0), (0.18, 0.15, 0.11)), 0.0018)
    plate = hull((0, 0.114, 0.052), [(0, 0, 0.0195), (0, 45, 0.036), (0, -45, 0.036), (90, 0, 0.052), (42, 0, 0.049), (90, 90, 0.036), (90, -90, 0.040), (90, 45, 0.056), (90, -45, 0.058), (180, 0, 0.03)], edge=0.0030)

    def latch(p):
        # A lever lies in the pocket of its plate and turns on a pin at one end.
        d = plate(p)
        well = np.maximum(np.abs(p[0]) - F(0.036), np.abs(p[2] - F(0.050)) - F(0.0185))
        d = sink(d, well, 0.0085, 0.0008, 0.2)
        lift = p[1] - F(0.1345) - (p[0] + F(0.030)) * F(0.045)
        bar = np.maximum(np.maximum(-(p[0] + F(0.034)), p[0] - F(0.040)), np.abs(p[2] - F(0.050)) - F(0.0110))
        lever = smax(bevel(lift, bar, 0.0006, 0.0026), -(lift + F(0.014)), 0.0006)
        lever = groove(lever, np.where((p[0] > 0.012) & (p[0] < 0.034), np.abs(np.abs(p[2] - F(0.050)) - F(0.0036)), F(1)), 0.0032, 0.0022)
        pin = np.maximum(np.sqrt((p[0] + F(0.0275)) ** 2 + (p[1] - F(0.1335)) ** 2) - F(0.0055), np.abs(p[2] - F(0.050)) - F(0.0205))
        return smin(np.minimum(d, lever), pin, 0.0006)
    b.add('buckle', 'pelvis', shape(latch), IRON, ((-0.07, 0.07, 0.0), (0.07, 0.16, 0.10)), 0.0013)

    def hips(p):
        s = HIPS(p)
        t = np.clip(p[1] / F(0.06) + F(0.5), 0, 1)
        o = GROIN(p[0], p[2]) * t + SEAT(p[0], p[2]) * (1 - t)
        d = bevel(s, o, 0.001, 0.006)
        d = raise_(d, np.maximum(np.maximum(GUARD(p[0], p[2]), o + F(0.006)), F(0.02) - p[1]), 0.0060, 0.0008, 0.7)
        d = groove(d, np.where(p[1] > 0.02, GUARD(p[0], p[2]) + F(0.0125), F(1)), 0.0040, 0.0035)
        return smax(d, -(s + F(0.014)), 0.002)
    b.add('hips', 'pelvis', shape(hips), SLATE, ((-0.18, -0.17, -0.17), (0.18, 0.14, 0.07)), 0.0022)
    rump(b)

    hinges(b, 0.156, 0.216)


SEATPLATE = trunk([(-0.130, 0.186, 0.150, 0.110, 0.180, 0.146), (-0.045, 0.212, 0.170, 0.120, 0.196, 0.152), (0.040, 0.176, 0.160, 0.120, 0.166, 0.136)], curve=0.05, soft=0.04)
RUMP = Outline([(0.034, 0.034), (0.40, 0.034), (0.40, -0.062), (0.176, -0.082, 0.008), (0.120, -0.112, 0.008), (0.060, -0.112, 0.006), (0.034, -0.088, 0.004)])


def rump(b):
    """Two plates over the seat, from the spine to the hinges. They belong to the hips, so nothing flaps when the legs move."""
    def f(p):
        s = SEATPLATE(p)
        o = np.maximum(RUMP(np.abs(p[0]), p[2]), p[1] + F(0.040) + np.maximum(-p[2] - F(0.05), 0) * F(0.5))
        d = bevel(s, o, 0.001, 0.007)
        d = groove(d, np.where(p[2] < 0.03, p[2] + F(0.018) + np.abs(p[0]) * F(0.10), F(1)), 0.007, 0.005, 0.0015)
        return smax(d, -(s + F(0.014)), 0.001)
    b.add('rump', 'pelvis', shape(f), TEAM, ((-0.24, -0.19, -0.13), (0.24, 0.0, 0.05)), 0.0022)


def hinges(b, side, out):
    """Carriers from the belt to the drums on which the hip plates turn. They sit on the axis of the hip."""
    _, y, z = b.frame('pelvis').local(np.asarray(b.frame('thighR').o, F))[:, 0]
    # They end behind the drums, so the hip plates turn freely in front of them.
    lean = (out - side - 0.028) / (0.075 - z)
    arm = Outline([(-0.044, 0.088, 0.006), (0.044, 0.088, 0.006), (0.040, z + 0.012, 0.01), (0.026, z - 0.022, 0.012), (-0.026, z - 0.022, 0.012), (-0.040, z + 0.012, 0.01)])

    top = lambda p: np.abs(p[0]) - F(side + 0.012) - (F(0.075) - p[2]) * F(lean)
    holes = bolts(top, [(0.4, y + v, 0.062) for v in (-0.026, 0.026)], (-1, 0, 0))

    def carrier(p):
        q = np.abs(p[0])
        face = q - F(side + 0.012) - (F(0.075) - p[2]) * F(lean)
        d = bevel(face, arm(p[1] - F(y), p[2]), 0.001, 0.007)
        for c in holes:
            d = fastener(d, np.stack([q, p[1], p[2]]), c, 0.0075)
        return smax(d, -(face + F(0.026)), 0.001)
    b.add('carriers', 'pelvis', shape(carrier), IRON, ((-0.27, -0.08, -0.10), (0.27, 0.08, 0.11)), 0.0020)
    r_ = lambda p: np.sqrt((p[1] - F(y)) ** 2 + (p[2] - F(z)) ** 2)

    def drum(p):
        q = np.abs(p[0]) - F(out)
        d = bevel(r_(p) - F(0.024), np.abs(q + F(0.008)) - F(0.024), 0.001, 0.005)
        return smax(d, -np.maximum(r_(p) - F(0.012), F(0.010) - q), 0.002)
    b.add('drums', 'pelvis', shape(drum), METAL, ((-0.27, -0.05, -0.08), (0.27, 0.05, 0.02)), 0.0018)


# Arms -----------------------------------------------------------------------------------------------

LEAN = np.radians(30)
CAP = Frame((0, 0, 0), (np.cos(LEAN), 0, np.sin(LEAN)), (0, 1, 0), (np.sin(LEAN), 0, -np.cos(LEAN)))      # Out, ahead and up in a shoulder with a relaxed arm.
SHOULDER = hull((0.004, 0, -0.004), [(90, 80, 0.084), (90, 38, 0.102), (90, 4, 0.106), (0, 10, 0.092), (180, 10, 0.092), (42, 14, 0.113), (138, 14, 0.113),
                                (-90, 40, 0.110)], both=False, curve=0.0215)
# A band of ceramic lies in the shoulder plate where blows land. Arc around the shoulder and height.
INSET = Outline([(-0.074, 0.016, 0.004), (0.074, 0.016, 0.004), (0.060, 0.046, 0.004), (-0.060, 0.046, 0.004)])


def yoke(b, s, top, m=SLATE):
    """The arm that carries the shoulder plates: from the chest over the collar bone to the joint."""
    fc, fj = b.frame('clavicle' + s), b.frame('upperarm' + s)
    side = sk.SIDES[s]
    x1, _, z1 = fc.local(np.asarray(fj.o, F))[:, 0]
    x1 = abs(x1)
    start = 0.114 - abs(float(np.asarray(fc.o).ravel()[0]))              # Within the wall of the collar.

    def f(p):
        x = p[0] * F(side)
        t = np.clip((x - F(0.05)) / F(x1 - 0.05), 0, 1.3)
        over = p[2] - F(top) * (1 - t) - F(z1 + 0.046) * t
        y = np.abs(p[1] + F(0.012)) - F(0.022) + t * F(0.008)
        d = bevel(over, y * F(0.79) + over * F(0.61), 0.001, 0.006)
        d = bevel(d, y - F(0.040), 0.001, 0.006)
        d = bevel(d, np.maximum(F(start) - x, x - F(x1 - 0.034)), 0.001, 0.008)
        return smax(d, -(over + F(0.048)), 0.002)
    lo, hi = sorted((0.03 * side, (x1 + 0.03) * side))
    b.add('yoke' + s, 'clavicle' + s, shape(f), m, ((lo, -0.12, -0.10), (hi, 0.08, 0.14)), 0.0020)


SLEEVE = facet(RING, [(0.040, *[0.061] * 8), (0.090, *[0.068] * 8), (0.130, *[0.076] * 8)], curve=0.036, soft=0.04)


def shoulder(b, s):
    """Three stacked plates that slide over each other when the arm goes up. The upper two are parts of a dome, the third is a sleeve around the arm."""
    yoke(b, s, 0.048)
    band = lambda q: INSET(np.arctan2(q[1], np.maximum(q[0], F(1e-3))) * F(0.100), q[2])
    for i, (inset, lo, hi) in enumerate(((0.0, -0.030, 1.0), (0.013, -0.046, 0.005))):
        def lame(p, inset=inset, lo=lo, hi=hi, i=i):
            q = CAP.local(p)
            s_ = SHOULDER(q) + F(inset) + (np.minimum(q[2], 0) * F(-0.10) if i == 0 else np.minimum(q[2] + F(0.006), 0) * F(0.75))
            o = np.maximum(F(lo) - q[2] + np.maximum(np.abs(q[1]) - F(0.045), 0) * F(0.35), q[2] - F(hi))
            o = np.maximum(o, F(-0.052 if i == 0 else 0.012) - q[0] - np.maximum(F(0.02) - q[2], 0) * F(0.5))
            d = bevel(s_, o, 0.001, (0.0105, 0.0080)[i])
            if i == 0:
                # A rolled lip stiffens the edge that takes the blows.
                d = raise_(d, np.maximum(-(o + F(0.016)), F(0.02) - q[0]), 0.0032, 0.0008, 1.4)
                d = raise_(d, o + F(0.036), 0.0040, 0.0008, 1.2)
                if DETAILED():
                    d = sink(d, band(q), 0.0045, 0.0008)
            return smax(d, -(s_ + F(0.012 if i == 0 else 0.010)), 0.001)
        b.add(f'pauldron{i + 1}' + s, 'pauldron' + s, shape(lame), TEAM, ((-0.14, -0.13, -0.14), (0.16, 0.13, 0.17)), 0.0020)
        if i == 0:
            b.dark(lambda p: band(CAP.local(p)) + F(0.001))

    def lock(p):
        # The one bolt that holds the band and the plate on the arm of the yoke.
        q = CAP.local(p)
        r = np.sqrt(q[1] ** 2 + (q[2] - F(0.031)) ** 2)
        s_ = SHOULDER(q) - F(0.0042)
        d = bevel(s_, r - F(0.0105), 0.0005, 0.0022)
        a = np.arctan2(q[1], q[2] - F(0.031))
        six = r * np.cos((a + F(np.pi / 6)) % F(np.pi / 3) - F(np.pi / 6)) - F(0.0050)
        return smax(smax(d, -np.maximum(six, -(s_ + F(0.0040))), 0.0004), -(s_ + F(0.012)), 0.0005)
    b.add('lock' + s, 'pauldron' + s, shape(lock), IRON, ((0.04, -0.03, -0.09), (0.16, 0.03, 0.09)), 0.0010)

    def sleeve(p):
        s_ = SLEEVE(p)
        o = np.maximum(np.maximum(F(0.052) - p[2], p[2] - F(0.130) + np.abs(p[1]) * F(0.25)), F(-0.004) - p[0])
        return smax(bevel(s_, o, 0.0008, 0.005), -(s_ + F(0.009)), 0.001)
    b.add('pauldron3' + s, 'upperarm' + s, shape(sleeve), SLATE, ((-0.03, -0.10, 0.04), (0.10, 0.10, 0.15)), 0.0018)
    outer = facet(RING, [(0.10, 0.066, 0.068, 0.066, 0.06, 0.06, 0.06, 0.064, 0.067), (0.20, 0.064, 0.066, 0.064, 0.06, 0.06, 0.06, 0.062, 0.065), (0.26, 0.060, 0.061, 0.058, 0.06, 0.06, 0.06, 0.057, 0.060)], curve=0.036, soft=0.04)

    def biceps(p):
        s_ = outer(p)
        o = np.maximum(np.maximum(F(0.120) - p[2], p[2] - F(0.236) + np.abs(p[1]) * F(0.30)), F(0.012) - p[0])
        d = groove(bevel(s_, o, 0.0008, 0.005), p[2] - F(0.196) + np.abs(p[1]) * F(0.30), 0.0150, 0.0035, 0.001)
        return smax(d, -(s_ + F(0.009)), 0.001)
    b.add('biceps' + s, 'upperarm' + s, shape(biceps), SLATE, ((-0.02, -0.09, 0.09), (0.09, 0.09, 0.26)), 0.0018)


GAUNTLET = facet(RING, [(-0.030, 0.072, 0.078, 0.064, 0.056, 0.054, 0.060, 0.070, 0.078), (0.055, 0.084, 0.088, 0.076, 0.064, 0.058, 0.066, 0.078, 0.088),
                        (0.140, 0.078, 0.081, 0.071, 0.060, 0.054, 0.061, 0.071, 0.080), (0.235, 0.060, 0.062, 0.056, 0.049, 0.045, 0.048, 0.054, 0.061)], curve=0.018, soft=0.06)


def gauntlet(b, s):
    top = Outline([(-0.150, 0.030), (-0.095, 0.012, 0.004), (-0.050, -0.006, 0.004), (0.050, -0.006, 0.004), (0.095, 0.012, 0.004), (0.150, 0.030), (0.125, 0.205, 0.004), (-0.125, 0.205, 0.004)])
    w = wrap(top, 0.064, front=0)

    def shell(p):
        s_ = GAUNTLET(p)
        d = bevel(s_, w(p), 0.0008, 0.0042)
        d = groove(d, np.where(p[0] > 0, p[2] - F(0.150) - np.abs(p[1]) * F(0.35), F(1)), 0.007, 0.005, 0.0015)
        for c in holes:
            d = fastener(d, p, c, 0.0075)
        d = pocket(d, strip(p), np.arctan2(p[1], np.maximum(p[0], F(1e-3))) * F(0.080), 0.0065)
        # A seal closes the shell behind the elbow.
        return np.minimum(smax(d, -(s_ + F(0.013)), 0.001), np.maximum(s_ + F(0.008), np.abs(p[2] - F(0.018)) - F(0.008) - F(0.003) * rib(np.sqrt(p[0] ** 2 + p[1] ** 2), 0.011)))
    holes = bolts(GAUNTLET, [(0.2, 0.0, 0.182)], (-1, 0, 0))
    inlay = Outline([(-0.0185, 0.022, 0.004), (0.0185, 0.022, 0.004), (0.0185, 0.108, 0.003), (0.0, 0.128, 0.003), (-0.0185, 0.108, 0.003)])
    strip = lambda p: np.maximum(inlay(np.arctan2(p[1], np.maximum(p[0], F(1e-3))) * F(0.080), p[2]), F(0.02) - p[0])
    b.add('gauntlet' + s, 'forearm' + s, shape(shell), TEAM, ((-0.08, -0.09, -0.05), (0.09, 0.09, 0.23)), 0.0018)
    b.dark(lambda p: np.minimum(np.maximum(GAUNTLET(p) + F(0.0095), p[2] - F(0.10)), strip(p) + F(0.001)))

    def under(p):
        s_ = GAUNTLET(p) + F(0.009)
        o = np.maximum(np.maximum(F(0.050) - p[2] - np.maximum(-p[1], 0) * F(0.5), p[2] - F(0.212)), p[0] + F(0.006))
        return smax(bevel(s_, o, 0.0008, 0.004), -(s_ + F(0.009)), 0.001)
    b.add('forearmplate' + s, 'forearm' + s, shape(under), SLATE, ((-0.08, -0.08, 0.02), (0.02, 0.08, 0.23)), 0.0018)
    cuff(b, s)
    elbow(b, s)


def cuff(b, s):
    ring = facet(RING, [(0.20, 0.050, 0.053, 0.052, 0.048, 0.046, 0.047, 0.050, 0.053), (0.26, 0.044, 0.048, 0.048, 0.044, 0.041, 0.042, 0.046, 0.048)], curve=0.030, soft=0.01)

    def f(p):
        s_ = ring(p)
        return smax(bevel(s_, np.abs(p[2] - F(0.229)) - F(0.0165), 0.0008, 0.005), -(s_ + F(0.014)), 0.001)
    b.add('wristring' + s, 'forearm' + s, shape(f), IRON, ((-0.07, -0.07, 0.20), (0.07, 0.07, 0.26)), 0.0016)


def elbow(b, s):
    cap = hull((0, 0, 0), [(180, 0, 0.068), (180, 44, 0.068), (180, -44, 0.068), (132, 0, 0.068), (90, 0, 0.058), (132, 40, 0.074), (132, -40, 0.074)], curve=0.036)

    def f(p):
        s_ = cap(p)
        o = np.maximum(p[1] + F(0.020) + np.abs(p[0]) * F(0.20), np.abs(p[2]) - F(0.056))
        return smax(bevel(s_, o, 0.0008, 0.005), -(s_ + F(0.010)), 0.001)
    b.add('elbow' + s, 'forearm' + s, shape(f), SLATE, ((-0.08, -0.10, -0.08), (0.08, 0.02, 0.08)), 0.0016)


# The Ram ----------------------------------------------------------------------------------------------

HOUSE = facet(RING, [(0.000, 0.106, 0.098, 0.070, 0.066, 0.052, 0.066, 0.070, 0.098), (0.050, 0.124, 0.122, 0.086, 0.076, 0.056, 0.076, 0.086, 0.122), (0.150, 0.124, 0.122, 0.086, 0.074, 0.054, 0.074, 0.086, 0.122),
                     (0.192, 0.112, 0.108, 0.074, 0.066, 0.050, 0.066, 0.074, 0.108)], curve=0.024, soft=0.02)
ROLL = 0.48
HAMMER = Outline([(-0.012, -0.060, 0.010), (0.018, -0.094, 0.008), (0.116, -0.094, 0.008), (0.156, -0.058, 0.008), (0.156, 0.058, 0.008), (0.116, 0.094, 0.008), (0.018, 0.094, 0.008), (-0.012, 0.060, 0.010)])


def ram(b, HOUSE=HOUSE, HAMMER=HAMMER, reach=0.352):
    fr = b.frame('forearmL')

    # One thick piston and two guides carry the hammer. Glands in the housing seal them, and the same pattern returns on the back of the hammer.
    places = ((0.0, 0.026, 0.040), (0.058, 0.0125, 0.0215), (-0.058, 0.0125, 0.0215))

    def round_(p, k, r):
        return np.sqrt((p[0] - F(0.080)) ** 2 + (p[1] - F(places[k][0])) ** 2) - F(r)

    def house(p):
        s = HOUSE(p)
        # The end at the elbow slants away from the biceps.
        d = bevel(s, np.maximum(F(0.004) - p[2] + np.maximum(p[1] + F(0.015), 0) * F(0.66), p[2] - F(0.188)), 0.001, 0.008)
        d = smax(d, -(np.sqrt(p[0] ** 2 + p[1] ** 2) - F(0.043)), 0.003)
        d = groove(d, p[2] - F(0.168), 0.008, 0.008, 0.002)
        pocket = np.maximum(np.maximum(s + F(0.014), F(0.050) - p[0]), F(0.181) - p[2])
        d = smax(d, -pocket, 0.002)
        for k in range(3):
            d = smin(d, np.maximum(round_(p, k, places[k][2] + 0.004), np.abs(p[2] - F(0.180)) - F(0.0060)), 0.0015)
        return d
    b.add('ramhouse', 'ram', reframe(b.frame('ram'), fr, shape(house)), IRON, ((-0.11, -0.12, -0.09), (0.13, 0.12, 0.17)), 0.0020)
    lid = Outline([(-0.150, 0.026, 0.004), (-0.012, 0.026, 0.004), (0.150, 0.130, 0.004), (0.150, 0.150, 0.004), (0.040, 0.150, 0.004), (0.028, 0.128, 0.004), (-0.028, 0.128, 0.004), (-0.040, 0.150, 0.004), (-0.150, 0.150, 0.004)])

    def cover(p):
        s = HOUSE(p) - F(0.012)
        o = np.maximum(lid(p[1], p[2]), F(0.020) - p[0])
        d = raise_(bevel(s, o, 0.001, 0.0065), o + F(0.018), 0.0040, 0.0008, 0.8)
        return smax(d, -(s + F(0.016)), 0.001)
    b.add('ramcover', 'ram', reframe(b.frame('ram'), fr, shape(cover)), TEAM, ((-0.02, -0.13, -0.07), (0.14, 0.13, 0.13)), 0.0020)

    # Pressure gauge on the thumb side, where the runner can read it. Its ring of light is the charge of the Ram.
    dial = fr.moved(0.0, 0.086, 0.128)
    ring_ = lambda q: np.sqrt(q[0] ** 2 + q[2] ** 2)

    def gauge(q):
        d = bevel(ring_(q) - F(0.0185), np.abs(q[1]) - F(0.0065), 0.0008, 0.0025)
        return smax(d, -np.maximum(ring_(q) - F(0.0145), F(0.0015) - q[1]), 0.0008)

    def charge(q):
        a = np.arctan2(q[0], q[2])
        d = np.maximum(np.abs(ring_(q) - F(0.0108)) - F(0.0022), np.abs(q[1] - F(0.001)) - F(0.002))
        n = F(np.pi / 4)
        gap = F(0.0012) - np.abs(a / n - np.round(a / n)) * n * F(0.0108)
        return smax(np.maximum(d, gap), (np.cos(a) * F(-1) - F(0.80)) * F(0.0108), 0.0004)
    b.add('gauge', 'ram', reframe(b.frame('ram'), dial, shape(gauge)), METAL, ((-0.07, 0.06, 0.03), (0.01, 0.11, 0.11)), 0.0010)
    b.add('lampgauge', 'ram', reframe(b.frame('ram'), dial, shape(charge)), LAMP, ((-0.07, 0.06, 0.03), (0.01, 0.11, 0.11)), 0.0007)

    def vent(p):
        s = HOUSE(p) - F(0.004)
        area = np.maximum(np.abs(p[2] - F(0.078)) - F(0.030), np.abs(p[1]) - F(0.030))
        d = bevel(s, area, 0.001, 0.004)
        t = p[2] / F(0.020)
        d = smax(d, -np.maximum(np.maximum(np.abs(t - np.round(t)) * F(0.020) - F(0.0045), np.abs(p[1]) - F(0.022)), -(d + F(0.008))), 0.001)
        return smax(d, F(0.100) - p[0], 0.001)
    b.add('ramvent', 'ramvent', reframe(b.frame('ramvent'), fr, shape(vent)), IRON, ((-0.06, -0.08, -0.05), (0.05, 0.08, 0.12)), 0.0016)

    def head(p):
        o = HAMMER(p[0], p[1])
        d = bevel(o, np.maximum(F(0.216) - p[2], p[2] - F(reach)), 0.002, 0.012)
        d = smax(d, -np.maximum(np.abs(p[2] - F(0.250)) - F(0.005), -(o + F(0.010))), 0.002)
        # The striking face: a rim and a recessed cross.
        d = smax(d, -np.maximum(o + F(0.024), F(reach - 0.011) - p[2]), 0.003)
        bar = np.minimum(np.abs(p[1]) - F(0.011), np.abs(p[0] - F(0.074)) - F(0.011))
        d = smin(d, np.maximum(np.maximum(bar, o + F(0.012)), np.abs(p[2] - F(reach - 0.014)) - F(0.012)), 0.002)
        # The channel for the hand, straight for the view of the player and turned for the others, who see the Ram rolled down, see ROLL in rig.ts.
        turned = p[0] * F(np.cos(ROLL)) + p[1] * F(np.sin(ROLL)), p[1] * F(np.cos(ROLL)) - p[0] * F(np.sin(ROLL))
        hollow = np.minimum(*(np.maximum(np.abs(y) - F(0.058), x - F(0.036)) for x, y in ((p[0], p[1]), turned)))
        hollow = np.maximum(hollow, F(0.20) - p[2])
        d = smax(d, -hollow, 0.006)
        # The back: a machined pocket with the seats of piston and guides, a rib on each side and four bolts.
        pocket = np.maximum(np.maximum(o + F(0.013), F(0.050) - p[0]), p[2] - F(0.2235))
        d = smax(d, -pocket, 0.002)
        for k in range(3):
            d = smin(d, np.maximum(round_(p, k, places[k][2]), np.abs(p[2] - F(0.2225)) - F(0.0055)), 0.0015)
        web = np.maximum(np.maximum(np.abs(np.abs(p[1]) - F(0.037)) - F(0.0035), np.abs(p[0] - F(0.095)) - F(0.050)), np.maximum(F(0.2185) - p[2], p[2] - F(0.23)))
        d = smin(d, web, 0.0015)
        for c in seats:
            d = fastener(d, p, c, 0.0065)
        return d
    seats = [(x, y, 0.2235) for x in (0.055, 0.128) for y in (-0.062, 0.062)]
    b.add('ramhead', 'ramhead', reframe(b.frame('ramhead'), fr, shape(head)), IRON, ((-0.07, -0.12, -0.07), (0.15, 0.12, 0.13)), 0.0020)
    rods = [cylinder((0.080, y, 0.030 + max(y, 0) * 0.62), (0.080, y, 0.250), r) for y, r, _ in places]
    b.add('ramrods', 'ramhead', reframe(b.frame('ramhead'), fr, shape(lambda p: np.minimum(np.minimum(rods[0](p), rods[1](p)), rods[2](p)))), METAL, ((-0.02, -0.10, -0.25), (0.10, 0.10, 0.03)), 0.0018)

    def seal(p):
        d = None
        for k, (_, r, out) in enumerate(places):
            x = round_(p, k, 0)
            step_ = np.minimum(np.maximum(x - F(out), p[2] - F(0.192)), np.maximum(x - F((r + out) / 2 + 0.001), p[2] - F(0.199)))
            ring = bevel(np.maximum(step_, F(0.176) - p[2]), F(r + 0.0006) - x, 0.0008, 0.0015)
            d = ring if d is None else np.minimum(d, ring)
        return d
    b.add('ramseal', 'ram', reframe(b.frame('ram'), fr, shape(seal)), RUBBER, ((-0.01, -0.10, 0.09), (0.12, 0.10, 0.16)), 0.0012)
    elbow(b, 'L')
    cuff(b, 'L')


# Legs ---------------------------------------------------------------------------------------------------

THIGHPLATE = facet(RING, [(-0.050, 0.100, 0.106, 0.102, 0.10, 0.10, 0.12, 0.126, 0.116), (0.150, 0.105, 0.112, 0.116, 0.106, 0.097, 0.100, 0.107, 0.109),
                          (0.360, 0.077, 0.084, 0.088, 0.080, 0.072, 0.074, 0.076, 0.078)], curve=0.055, soft=0.09)
GREAVE = facet(RING, [(0.020, 0.078, 0.084, 0.084, 0.080, 0.072, 0.074, 0.074, 0.076), (0.110, 0.096, 0.100, 0.092, 0.092, 0.084, 0.100, 0.108, 0.106), (0.292, 0.076, 0.083, 0.087, 0.078, 0.070, 0.077, 0.083, 0.083),
                      (0.385, 0.099, 0.106, 0.114, 0.098, 0.085, 0.092, 0.102, 0.103)], curve=0.048, soft=0.07)

# Edge of the thigh plate, and how far below the shoulder its lowest plate lies.
LINE = wrap(Outline([(-0.150, 0.190, 0.01), (-0.060, 0.156, 0.01), (0.040, 0.112, 0.01), (0.196, 0.110, 0.02), (0.204, 0.170, 0.01), (0.180, 0.280, 0.008), (0.110, 0.310, 0.008), (0.050, 0.345, 0.008), (-0.080, 0.345, 0.008), (-0.145, 0.300, 0.008)]), 0.108, front=62)

HANG = Outline([(-0.040, 0.016, 0.012), (-0.026, -0.030, 0.014), (0.026, -0.030, 0.014), (0.040, 0.016, 0.012), (0.066, 0.046, 0.008), (0.066, 0.140, 0.010), (0.038, 0.204, 0.008), (-0.030, 0.204, 0.008), (-0.062, 0.150, 0.010), (-0.066, 0.046, 0.008)])


def leg(b, s):
    ham = wrap(Outline([(-0.066, 0.128, 0.006), (0.060, 0.128, 0.006), (0.076, 0.152, 0.006), (0.064, 0.232, 0.006), (0.030, 0.262, 0.006), (-0.034, 0.262, 0.006), (-0.066, 0.232, 0.006), (-0.080, 0.152, 0.006)]), 0.115, front=-96)

    def hung(border, out):
        def f(p):
            s_ = THIGHPLATE(p) - F(out)
            return smax(bevel(s_, border(p), 0.001, 0.007), -(s_ + F(0.013)), 0.001)
        return shape(f)

    def tasset(p):
        # It hangs on the drum at the side of the hip and swings flat past the thigh plate, so its face never dips toward the leg.
        y = np.abs(p[1])
        s_ = p[0] - F(0.1245) + (np.sqrt((y - F(0.034)) ** 2 + F(0.020) ** 2) + y - F(0.034)) * F(0.15) + np.maximum(p[2] - F(0.120), 0) * F(0.10)
        o = HANG(p[1], p[2])
        d = bevel(s_, o, 0.001, 0.0055)
        d = raise_(d, o + F(0.020), 0.0045, 0.0008, 0.8)
        return smax(d, -np.maximum(s_ + F(0.013), -o - F(0.5)), 0.001)
    b.add('tasset' + s, 'skirt' + s, shape(tasset), TEAM, ((0.09, -0.10, -0.06), (0.16, 0.10, 0.23)), 0.0020)
    b.add('ham' + s, 'thigh' + s, hung(ham, -0.004), SLATE, ((-0.12, -0.16, 0.07), (0.13, 0.0, 0.29)), 0.0022)
    line = LINE

    slot_ = wrap(Outline([(0.012, 0.236, 0.006), (0.030, 0.222, 0.004), (0.084, 0.222, 0.004), (0.084, 0.290, 0.006), (0.050, 0.314, 0.004), (0.012, 0.314, 0.006)]), 0.090, front=62)

    def cuisse(p):
        s_ = THIGHPLATE(p)
        o = line(p)
        d = bevel(s_, o, 0.001, 0.009)
        d = sink(d, slot_(p), 0.0060, 0.001)
        d = groove(d, o + F(0.0165), 0.0040, 0.0035)
        return smax(d, -(s_ + F(0.013)), 0.001)
    b.add('cuisse' + s, 'thigh' + s, shape(cuisse), TEAM, ((-0.13, -0.15, 0.06), (0.14, 0.14, 0.37)), 0.0022)
    b.dark(lambda p: slot_(p) + F(0.001))
    cap = hull((0, 0.004, 0), [(0, -4, 0.090), (0, 40, 0.092), (0, -44, 0.094), (46, 0, 0.096), (90, 0, 0.082), (58, 34, 0.092), (52, -34, 0.104), (90, 40, 0.092)], curve=0.018)

    def knee(p):
        s_ = cap(p)
        o = np.maximum(F(0.006) - p[1] + np.abs(p[2]) * F(0.35), np.abs(p[2]) - F(0.070))
        pad = np.maximum(np.abs(p[0]) - F(0.036) + np.abs(p[2]) * F(0.22), np.abs(p[2] + F(0.004)) - F(0.043))
        return smax(raise_(bevel(s_, o, 0.001, 0.006), pad, 0.0045, 0.0008, 0.8), -(s_ + F(0.014)), 0.001)
    b.add('knee' + s, 'knee' + s, shape(knee), IRON, ((-0.10, -0.03, -0.09), (0.10, 0.11, 0.09)), 0.0018)
    front = wrap(Outline([(-0.125, 0.100, 0.008), (-0.070, 0.056, 0.006), (0.070, 0.056, 0.006), (0.125, 0.100, 0.008), (0.118, 0.250, 0.02), (0.128, 0.366, 0.006), (0.066, 0.366, 0.01), (0.040, 0.318, 0.006),
                          (-0.040, 0.318, 0.006), (-0.066, 0.366, 0.01), (-0.128, 0.366, 0.006), (-0.118, 0.250, 0.02)]), 0.080)

    def greave(p):
        s_ = GREAVE(p)
        o = front(p)
        d = bevel(s_, o, 0.001, 0.0050)
        d = raise_(d, np.maximum(o + F(0.024), np.abs(np.arctan2(p[0], p[1])) * F(0.090) - F(0.036)), 0.0045, 0.0008, 0.8)
        d = pocket(d, well(p), np.arctan2(p[0], p[1]) * F(0.090), 0.0085)
        for c in stud:
            d = fastener(d, p, c, 0.0075)
        return smax(d, -(s_ + F(0.014)), 0.001)
    mill = Outline([(-0.0195, 0.128, 0.004), (0.0195, 0.128, 0.004), (0.0185, 0.246, 0.003), (0.0, 0.272, 0.003), (-0.0185, 0.246, 0.003)])
    well = lambda p: np.maximum(mill(np.arctan2(p[0], np.maximum(p[1], F(1e-3))) * F(0.090), p[2]), F(0.02) - p[1])
    stud = bolts(lambda p: GREAVE(p) - F(0.0045), [(0.0, 0.3, 0.104)], (0, -1, 0))
    b.add('greave' + s, 'shin' + s, shape(greave), TEAM, ((-0.12, -0.11, 0.02), (0.12, 0.13, 0.40)), 0.0018)
    b.dark(lambda p: well(p) + F(0.001))

    def calf(p):
        s_ = GREAVE(p) + F(0.007)
        o = np.maximum(np.maximum(F(0.060) - p[2], p[2] - F(0.345)), p[1] - F(0.030))
        d = bevel(s_, o, 0.001, 0.005)
        d = groove(d, np.where(p[1] < -0.02, p[2] - F(0.215), F(1)), 0.008, 0.006, 0.002)
        return smax(d, -(s_ + F(0.010)), 0.001)
    b.add('calf' + s, 'shin' + s, shape(calf), SLATE, ((-0.12, -0.12, 0.03), (0.12, 0.05, 0.36)), 0.0020)
    boot(b, s)


FOOT = hull((0, 0.050, -0.050), [(90, 9, 0.066), (90, 42, 0.083), (0, 78, 0.081), (0, 7, 0.171), (0, 42, 0.153), (40, 8, 0.168), (42, 50, 0.124), (180, 7, 0.141), (138, 7, 0.133), (180, 82, 0.084)], curve=0.014)
SHAFT = facet(RING, [(-0.04, *[0.068] * 8), (0.030, *[0.063] * 8), (0.080, 0.060, 0.060, 0.060, 0.060, 0.060, 0.060, 0.063, 0.060)], curve=0.034, soft=0.03)
WELT = 0.0145      # How far the sole stands out beyond the shape of the foot. The plates lie 8 mm outside of it.


def boot(b, s):
    """Foot frame: x outward, y toward the toes, z up. The floor is at z = -0.100."""
    def body(p):
        shaft = np.maximum(SHAFT(p), np.maximum(p[2] - F(0.064), F(-0.05) - p[2]))
        d = smin(FOOT(p) + F(0.001), shaft, 0.02)
        d = smax(d, F(-0.082) - p[2], 0.003)
        return d - band_mask(p[1], 0.080, 0.140, 0.02) * F(0.003) * rib(p[1] + p[2] * F(0.3), 0.0165)
    b.add('boot' + s, 'foot' + s, shape(body), RUBBER, ((-0.10, -0.14, -0.11), (0.10, 0.29, 0.09)), 0.0022)

    def sole(p):
        # It follows the foot all the way round, as if it was cut along it.
        o = FOOT(np.stack([p[0], p[1], np.full_like(p[2], -0.066)])) - F(WELT)
        z = p[2] - np.maximum(p[1] - F(0.150), 0) ** 2 * F(2.0)
        d = bevel(o + (z + F(0.07)) * F(0.10), np.abs(z + F(0.0760)) - F(0.0240), 0.001, 0.006)
        # A welt runs around it where the upper is sewn on.
        d = groove(d, z + F(0.066), 0.0040, 0.0035)
        d = smax(d, p[2] + F(0.050), 0.002)
        t = p[1] / F(0.036)
        d = smax(d, -np.maximum(np.abs(t - np.round(t)) * F(0.036) - F(0.006), z + F(0.088)), 0.002)
        return smax(d, -np.maximum(np.abs(p[1] - F(0.024)) - F(0.026), z + F(0.086)), 0.003)
    b.add('sole' + s, 'foot' + s, shape(sole), RUBBER, ((-0.10, -0.15, -0.12), (0.10, 0.29, -0.02)), 0.0022)

    def toecap(p):
        s_ = FOOT(p) - F(0.008)
        o = np.maximum(F(0.132) + np.abs(p[0]) * F(0.10) - p[1], F(-0.074) - p[2])
        return smax(bevel(s_, o, 0.001, 0.006), -(s_ + F(0.011)), 0.001)
    b.add('toecap' + s, 'toe' + s, move(shape(toecap), 0, -0.130, 0.066), SLATE, ((-0.10, -0.03, -0.04), (0.10, 0.17, 0.12)), 0.0018)

    def heel(p):
        s_ = FOOT(p) - F(0.008)
        o = np.maximum(np.maximum(p[1] - F(0.034) - p[2] * F(0.5), p[2] - F(0.016) + np.maximum(p[1] + F(0.050), 0) * F(0.55)), F(-0.074) - p[2])
        return smax(bevel(s_, o, 0.001, 0.006), -(s_ + F(0.011)), 0.001)
    b.add('heel' + s, 'foot' + s, shape(heel), SLATE, ((-0.10, -0.15, -0.08), (0.10, 0.03, 0.03)), 0.0018)

    def instep(p):
        s_ = FOOT(p) - F(0.007)
        o = np.maximum(np.maximum(np.abs(p[1] - F(0.082)) - F(0.042), F(-0.074) - p[2]), F(0.024) - p[1] + p[2] * F(0.5))
        return smax(bevel(s_, o, 0.001, 0.005), -(s_ + F(0.010)), 0.001)
    b.add('instep' + s, 'foot' + s, shape(instep), SLATE, ((-0.10, 0.03, -0.08), (0.10, 0.14, 0.09)), 0.0018)


def make(pose=None, offset=(0, 0, 0)):
    b = Body(pose, offset)
    undersuit(b)
    helmet(b)
    torso(b)
    ram(b)
    gauntlet(b, 'R')
    for s in 'RL':
        shoulder(b, s)
        hand(b, s)
        leg(b, s)
    return b


# Triangles and texture density where this suit differs, see build.py.
BUDGET = {'brow': (1200, 1.5), 'cheeks': (1100, 1.6), 'sightplate': (520, 1.9), 'biceps': (460, 1.0)}
