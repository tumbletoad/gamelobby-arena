"""Texture maps read straight from the shapes: exact normals and curvature, then paint and wear.

Images here have row 0 at v = 0. They are flipped once, when written.
"""
import numpy as np
import sdf
from armour import sight_
from sdf import F, evaluate, gradient
from design import SUIT, TEAM, METAL, IRON, RUBBER, GLASS, SLATE, LAMP


def raster(uv, size):
    """Triangle index and barycentric weights for each texel. uv is (triangles, 3, 2)."""
    tri = np.full((size, size), -1, np.int32)
    bary = np.zeros((size, size, 3), F)
    px = uv.astype(np.float64) * size - 0.5
    lo = np.maximum(np.floor(px.min(1)).astype(int), 0)
    hi = np.minimum(np.ceil(px.max(1)).astype(int), size - 1)
    for i in range(len(px)):
        (ax, ay), (bx, by), (cx, cy) = px[i]
        det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if abs(det) < 1e-9:
            continue
        x0, y0, x1, y1 = lo[i, 0], lo[i, 1], hi[i, 0], hi[i, 1]
        X = np.arange(x0, x1 + 1)[None, :]
        Y = np.arange(y0, y1 + 1)[:, None]
        v = ((X - ax) * (cy - ay) - (cx - ax) * (Y - ay)) / det
        w = ((bx - ax) * (Y - ay) - (X - ax) * (by - ay)) / det
        u = 1 - v - w
        m = (u >= -1e-6) & (v >= -1e-6) & (w >= -1e-6)
        if m.any():
            ys, xs = np.nonzero(m)
            tri[y0 + ys, x0 + xs] = i
            bary[y0 + ys, x0 + xs] = np.stack([u[m], v[m], w[m]], 1)
    return tri, bary


# Noise on points ------------------------------------------------------------------

def _hash(i, j, k, seed):
    h = (i * 374761393 + j * 668265263 + k * 2147483647 + seed * 974711) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF).astype(F) / F(65535)


def _value(p, seed):
    i = np.floor(p).astype(np.int64)
    f = p - i
    f = f * f * f * (f * (f * 6 - 15) + 10)
    out = np.zeros(p.shape[1], F)
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                w = (f[0] if a else 1 - f[0]) * (f[1] if b else 1 - f[1]) * (f[2] if c else 1 - f[2])
                out += (w * _hash(i[0] + a, i[1] + b, i[2] + c, seed)).astype(F)
    return out * 2 - 1


def noise(p, size, octaves=1, seed=1, stretch=(1, 1, 1)):
    """Smooth noise about -1..1 with features of `size` metres."""
    q = (p / np.asarray(stretch, F).reshape(3, 1) / F(size)).astype(F)
    total, amp, norm = 0, 1.0, 0.0
    for o in range(octaves):
        total = total + amp * evaluate(lambda x, o=o: _value(x, seed + o * 17), q * F(2 ** o) + F(o * 13.7))
        norm += amp
        amp *= 0.5
    return total / F(norm)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return (t * t * (3 - 2 * t)).astype(F)


def mix(a, b, t):
    return a + (b - a) * t


def lin(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(F).reshape(3, 1)


STEEL = lin('#9d9a93')
PRIMER = lin('#38393a')
DUST = lin('#72695d')
GRIME = lin('#171718')
# Arms and tool are held in front of the trunk, so their dark parts are a step lighter than it.
# What lies behind the paint of the face is one dark family, so the slot, the gap and the inlet read as one cut.
FACE = ('helmet', 'sightplate', 'jaw')
ARM = ('biceps', 'pauldron3', 'forearmplate', 'elbow', 'handplate', 'knuckle')
# How much lighter each painted plate is than the middle. Neighbours lie apart, as plates do that were coated and replaced at different times.
VALUE = {'brow': 0.09, 'cheeks': -0.11, 'collar': 0.07, 'plastron': -0.07, 'blades': -0.08, 'pauldron1': 0.10, 'pauldron2': -0.15, 'gauntletR': 0.05, 'gauntletL': -0.06, 'ramcover': 0.06,
         'tasset': -0.12, 'rump': 0.06, 'cuisse': 0.08, 'greave': -0.07}
# How much each part rubs against something. Everything else keeps its paint.
CONTACT = {'toecap': 1.0, 'heel': 0.8, 'knee': 1.0, 'elbow': 1.0, 'ramhead': 1.0, 'ramhouse': 0.5, 'ramcover': 0.52, 'handplate': 0.8, 'knuckle': 0.8, 'gauntlet': 0.56, 'wristring': 0.7,
           'pauldron1': 0.70, 'lock': 0.9, 'damper': 0.7, 'forelatch': 0.8, 'pauldron2': 0.80, 'pauldron3': 0.45, 'tasset': 0.72, 'cuisse': 0.40, 'greave': 0.62, 'belt': 0.45, 'buckle': 0.75, 'carriers': 0.6, 'collar': 0.36, 'brow': 0.26, 'instep': 0.4, 'key': 0.4,
           'plastron': 0.26, 'blades': 0.34, 'rump': 0.46, 'cheeks': 0.22, 'lame': 0.35, 'hips': 0.3}

# Where two pressings of a large plate meet: 0 on the line, in metres, in the frame of the part.
LINES = {
    'blades': lambda p: p[2] - F(0.100) - np.abs(p[0]) * F(0.25),
    'collar': lambda p: np.where(p[1] < 0, np.abs(p[0]) - F(0.062), F(1)),
    'cuisse': lambda p: p[2] - F(0.205) - p[1] * F(0.35),
    'rump': lambda p: np.abs(p[0]) - F(0.050),
}
# Pieces of one part that were coated on different days: the piece is the side of 0 on which a point lies.
PIECES = {
    'brow': lambda p: p[0] + F(0.0275),
    'cheeks': lambda p: p[0] + F(0.0255),
    'plastron': lambda p: p[2] - F(0.078) - np.abs(p[0]) * F(0.26),
    'gauntletR': lambda p: p[2] - F(0.114) - np.sign(p[1]) * np.maximum(np.abs(p[1]) - F(0.0285), 0) * F(0.52),
    'gauntlet': lambda p: p[2] - F(0.150) - np.abs(p[1]) * F(0.35),
    'greave': lambda p: np.abs(np.arctan2(p[0], p[1])) * F(0.090) - F(0.036),
}
# Cloth of the suit: the bone it follows, how far it reaches around it, and the number of cords that run along it.
CLOTH = (('upperarm', 0.075, 60), ('forearm', 0.062, 52), ('thigh', 0.115, 88), ('shin', 0.085, 70))


def limbs(p, body):
    """Turn around the nearest limb (0 to 1), way along it in metres, and its number of cords, for cloth in the rest pose."""
    best = np.full(p.shape[1], F(1.5), F)
    turn, along, cords = (np.arctan2(p[0], p[1] + F(0.01)) / F(2 * np.pi)).astype(F), p[2].astype(F).copy(), np.full(p.shape[1], F(120), F)
    for (name, reach, n), end in zip(CLOTH, ('forearm', 'hand', 'shin', 'foot')):
        for s in 'RL':
            at = body.frame(name + s)
            q = at.local(p)
            size = float(np.sqrt(((at.o - body.frame(end + s).o) ** 2).sum()))
            off = np.sqrt(q[0] ** 2 + q[1] ** 2 + np.maximum(np.maximum(-q[2], q[2] - F(size)), 0) ** 2) / F(reach)
            near = off < best
            best = np.where(near, off, best)
            turn = np.where(near, np.arctan2(q[1], q[0]) / F(2 * np.pi), turn).astype(F)
            along, cords = np.where(near, q[2], along).astype(F), np.where(near, F(n), cords).astype(F)
    return turn, along, cords


def contact(name):
    return max((v for k, v in CONTACT.items() if name.startswith(k)), default=0.0)


def paint(part, p, local, up, curv, wide, ao, glow, zone, inside, body=None, near=None):
    """Colour, roughness, metalness, team mask, height, glow and loose dust for the texels of one part.

    up is 1 where a face looks at the sky, curv is the sharpness of small edges (positive on ridges), wide the same over a larger reach.
    inside is 1 on the back of a plate, which wears bare graphite.
    """
    m, name = part.mat, part.name
    c = np.zeros((3, p.shape[1]), F)
    rough, metal, team, height, loose = (np.zeros(p.shape[1], F) for _ in range(5))
    seed = sum(map(ord, name.rstrip('LR'))) + (500 if name.endswith('L') else 0)
    big = noise(p, 0.11, 3, seed)
    mid = noise(p, 0.028, 3, seed + 3)
    fine = noise(p, 0.0065, 3, seed + 5)
    low = 1 - step(0.02, 0.50, p[2])
    seam = np.clip(-curv * 1.3, 0, 1)
    hollow = np.clip(seam + (1 - step(0.20, 0.80, ao)) * 0.55, 0, 1)
    rub = contact(name)
    if name == 'cheeks':
        # The guards wear at the rim below the slot, where hands take the helmet, and where the lining of the collar rubs them.
        lining = next(q for q in body.parts if q.name == 'lining')
        touch = 1 - step(0.004, 0.018, lining.shape(body.frame('chest').local(p)))
        rub = 0.08 + 0.50 * np.maximum(step(0.050, 0.060, local[2]) * step(0.03, 0.05, local[1]), touch)
    # nook is 1 in an inner corner and fades over a centimetre, lip is 1 on an edge and fades over four millimetres.
    nook, lip = near if near else (np.zeros(p.shape[1], F),) * 2
    # Paint wears on the outer edges of a plate. The lips of a groove lie too low to touch anything.
    edge = np.clip(curv, 0, 1) * step(0.08, 0.42, wide)
    if m in (TEAM, SLATE):
        # Painted alloy: a tough, dry coat that no two plates took the same way. The colour of the team is multiplied in by the game.
        # The dark plates are fired ceramic: denser, smoother and even, without any metal under it.
        fired = m == SLATE
        coat = not fired
        tone = 0.085 * np.sin(seed * 12.9898)
        if coat:
            tone = max((v for k, v in VALUE.items() if name.startswith(k)), key=abs, default=0.0) + 0.02 * np.sin(seed * 12.9898)
        dark = np.ones(p.shape[1], F) if m == SLATE else zone if zone is not None else np.zeros(p.shape[1], F)
        dark = np.maximum(dark, inside)
        base = mix(lin('#8b8372'), lin(('#5a6066' if name.startswith(ARM) else '#282c2f' if name in FACE else '#42474c') if fired else '#2c3033' if name in ('brow', 'cheeks') else '#474b4f'), dark) * (1 + tone + (0.04 if fired else 0.12) * big + (0.02 if fired else 0.075) * mid)
        # Where the coat is clean it has more pigment than the mean, because dust and wear take some away elsewhere.
        team = 0.94 * (1 - dark)
        # Broad patches where hands, rain and heat have left the coat duller or tighter.
        wash = noise(p, 0.19, 2, seed + 71, (1, 1, 1.7))
        rough = 0.45 + 0.07 * big + 0.05 * mid
        base = base * (1 + (0.10 if fired else 0.26) * wash)
        # Wear has torn borders 3 to 12 mm wide. So they are plain at arm's length and melt into the mean colour by 8 m.
        torn = 0.60 * mid + 0.40 * fine
        if coat:
            rough = 0.68 + tone * 0.4 + 0.05 * big + 0.05 * mid + 0.03 * fine
            # The sun has bleached what looks up: paler, and with less of its colour.
            sunned = step(-0.10, 0.95, up) * np.clip(0.75 + 0.8 * wash, 0, 1) * (1 - inside)
            base = base * (1 + 0.06 * sunned)
            team = team * (1.045 - 0.13 * sunned)
            # Grain of the sprayed coat. Two texels wide, so the smaller levels of the texture lose it by 3 m.
            spray = noise(p, 0.0042, 2, seed + 33)
            base = base * (1.028 + 0.10 * spray)
            rough = rough + 0.05 * spray
        if name in FACE:
            rough = rough + 0.13
        if name == 'cheeks':
            # The large flat guards get duller toward the chin, where breath and dust settle.
            fall = 1 - step(-0.050, 0.050, local[2] + 0.012 * big)
            rough = rough + 0.13 * fall - 0.05 * (1 - fall)
            base = base * (1 - 0.09 * fall)
        if name.startswith(('gauntlet', 'ramcover')):
            # Sleeves, straps and tools have rubbed the forearm smooth in places.
            rough = rough + mix(-0.13, 0.08, step(-0.35, 0.45, noise(local, 0.042, 3, seed + 95, (1, 1, 2.0))))
        # Each plate is a little darker toward its lower end, so it reads as one piece with a top and a bottom.
        lie = p[2] if part.bone is None or part.bone in ('head', 'chest', 'pelvis', 'spine1', 'spine2') else -local[2] if part.bone[:-1] in ('thigh', 'shin', 'upperarm', 'forearm') else p[2]
        ends = np.percentile(lie, (4, 96))
        down = step(ends[0], ends[1], lie)
        base = base * (mix(F(0.75), F(1.10), down) if coat else mix(F(0.84), F(1.05), down))
        # Water has run down from the upper edge for years and left slow, dull stains.
        stain = step(0.05, 0.75, noise(p, 0.016, 2, seed + 81, (1, 1, 11)) + 0.35 * big) * step(0.12, 0.85, down) * (1 - inside)
        base = base * (1 - (0.07 if fired else 0.15) * stain)
        rough = rough + (0.05 if fired else 0.09) * stain
        run = np.zeros(p.shape[1], F)
        if coat:
            # Dirt that rain has carried down from an edge: narrow and wide runs in a few loose groups, strongest right below it. Between the groups the coat stays clean.
            group = step(0.02, 0.42, noise(p, 0.075, 2, seed + 85, (1, 1, 2.2)))
            run = np.maximum(step(0.26, 0.62, noise(p, 0.0050, 1, seed + 83, (1, 1, 30)) + 0.20 * fine), 0.65 * step(0.22, 0.66, noise(p, 0.0120, 1, seed + 84, (1, 1, 13)) + 0.35 * torn))
            run = run * group * step(0.10, 0.90, down) * np.clip(1.2 - np.abs(up), 0, 1) * (1 - inside)
        # Large plates are pressed from two pieces. The joint is filled and painted over, and only just shows.
        line = next((f for k, f in LINES.items() if name.startswith(k)), None)
        piece = line or next((f for k, f in PIECES.items() if name.startswith(k)), None)
        if piece and not fired:
            batch = step(-0.0008, 0.0008, piece(local)) * 2 - 1
            batch = batch * (1 if np.sin(seed * 7.77) > 0 else -1)
            base = base * (1 + 0.075 * batch)
            rough = rough - 0.055 * batch
        joint = (1 - step(0.0006, 0.0017, np.abs(line(local)))) * (1 - inside) if line else np.zeros(p.shape[1], F)
        base = base * (1 - 0.30 * joint)
        # Long, faint scuffs where a plate is touched often.
        scuff = step(0.42, 0.74, noise(local, 0.0024, 2, seed + 61, (1, 1, 16))) * step(0.0, 0.6, noise(p, 0.055, 2, seed + 63)) * np.minimum(rub * 1.6, 1) * (1 - inside)
        base = base * (1 + 0.16 * scuff)
        rough = rough + (0.10 if fired else -0.13) * scuff
        # Paint gathers and darkens in seams. Over ridges hands and straps have polished it thin.
        ridge = np.clip(edge * 1.25 - 0.12 + 0.25 * mid, 0, 1) * (1 - inside)
        # The light finds such an edge by its gloss. A paler colour there would draw an outline around every plate.
        base = mix(base * (1 - 0.55 * seam), base * 1.10, ridge)
        rough = rough - 0.24 * ridge
        # Faces that look up are bleached and those below are not, which keeps the outline apart from a dark wall.
        base = base * (1 + 0.30 * np.clip(up, 0, 1) - 0.12 * np.clip(-up, 0, 1))
        height = 0.000004 * noise(p, 0.0010, 2, seed + 31) if fired else 0.000034 * noise(p, 0.0034, 2, seed + 31) + 0.00016 * noise(p, 0.045, 2, seed + 33) - 0.00035 * joint
        if fired:
            # An edge that was hit has lost a flake and shows the paler core.
            chip = step(0.90, 1.00, edge * 1.10 + fine * 0.42 + mid * 0.40 + big * 0.40 - (1 - rub) * 0.46) * (1 - inside)
            base = mix(base, lin('#6f7275'), chip)
            rough = mix(rough, 0.80, chip)
            height = height - 0.00030 * chip
            if getattr(part, 'ring', None):
                ring = 1 - step(0.0052, 0.0062, part.ring(local))
                base = mix(base * 0.42, lin('#505153') * (1 + 0.14 * mid + 0.35 * edge), ring)
                rough, metal = mix(rough + 0.12, 0.42 + 0.06 * mid, ring), 0.45 * ring
        elif np.any(rub):
            spot = step(0.02, 0.42, noise(p, 0.060, 2, seed + 91) + 0.30 * (rub - 0.5) + 0.25 * np.clip(wide, 0, 1))
            k = (edge * 1.10 - inside + wide * 0.30 + fine * 0.38 + mid * 0.42 + big * 0.30 - (1 - rub) * 0.40) * (0.35 + 0.65 * spot)
            bare, ring = step(0.92, 1.02, k), step(0.72, 0.80, k)
            # First the coat gets thin and pale, then the primer shows in flakes, and metal only at the very edge.
            touch = 1.25 * lip + 0.40 * edge + 0.62 * noise(p, 0.021, 3, seed + 121) + 0.35 * fine - (1 - max(float(np.max(rub)), 0.50)) * 0.26 - inside
            thin = step(0.26, 0.56, touch)
            team = team * (1 - 0.42 * thin)
            rough = rough - 0.08 * thin
            flake = step(0.60, 0.67, touch) * step(-0.05, 0.22, noise(p, 0.070, 2, seed + 123) + 0.5 * (rub - 0.45))
            flake = flake * (1 - 0.8 * dark)
            ring = np.maximum(ring, flake)
            bare = np.maximum(bare, step(0.98, 1.06, touch) * flake)
            base = mix(mix(base, PRIMER, ring), STEEL * 0.72, bare)
            rough = mix(mix(rough, 0.68, ring), 0.38 + 0.08 * fine, bare)
            metal = bare.copy()
            team = team * (1 - ring) * (1 - bare)
            height = height - 0.00016 * ring
        # Dust from the ground: thick on the feet, a breath of it up to the hips, more where a face looks up.
        dust = np.clip(1 - p[2] / F(0.95), 0, 1) ** 1.9 * (0.20 + 0.65 * np.maximum(big + mid * 0.5, 0) + 0.16 * np.clip(up, 0, 1))
        # Below the knee it lies in every wet stain and along the lower edges.
        shin = np.clip(1 - p[2] / F(0.52), 0, 1)
        dust = dust + shin * (0.05 + 0.24 * step(-0.10, 0.55, 0.7 * big + 0.45 * mid + 0.25 * fine) + 0.14 * stain)
        dirt = np.clip(hollow * (0.42 + 0.35 * mid) + dust * (1 - inside), 0, 0.75)
        tint = np.clip(low * 0.9 + 0.08, 0, 1)
        if coat:
            # Grime sits in every inner corner and under the edge of the next plate, and thins out over a finger's width.
            corner = step(0.00, 0.50, nook + 0.22 * torn * (1 - dark)) * 0.62 + (1 - step(0.30, 0.90, ao + 0.30 * torn)) * 0.30
            # Dry dust lies in patches on what looks up, hangs along the lower end of a plate, and splashes up from the ground.
            lies = step(0.20, 0.85, up) * step(-0.05, 0.20, big + 0.85 * torn) * 0.34
            hangs = (1 - step(0.02, 0.34, down + 0.35 * torn + 0.10 * big)) * (0.15 if name.startswith(('gauntlet', 'ramcover')) else 0.24)
            near_ground = np.clip(1.02 - p[2] / F(0.90), 0, 1) * (1 - 0.7 * dark) * name.startswith(('tasset', 'cuisse', 'greave'))
            splash = step(0.72, 0.86, noise(p, 0.0100, 2, seed + 111) + 0.45 * near_ground + 0.30 * mid + 0.12 * fine) * near_ground ** 0.7 * 0.62
            film = np.maximum(np.maximum(lies, hangs), splash) * (1 - inside)
            more = np.clip(corner + run * 0.34, 0, 0.75) * (1 - inside)
            tint = np.clip((tint * dirt + film + more * 0.16) / np.maximum(dirt + film + more, 1e-4), 0, 1)
            dirt = np.clip(dirt + np.maximum(more, film) * (1 - dirt), 0, 0.85)
        rough = mix(rough, 0.82, dirt)
        metal = metal * (1 - dirt)
        team = team * (1 - dirt * 0.7)
        # Dust is warm and stands out far more on a blue coat than on a red one. So the game lays it on the coat itself, as strongly as the colour can take.
        # Grime, and the dust on dark places, look the same on everybody and stay in the colour. At full strength both together give the same picture as one layer.
        if coat:
            loose = dirt * tint * (1 - dark)
            team = team / (1 - loose * 0.7)
            tint = tint * dirt * dark / np.maximum(dirt - loose, 1e-4)
            dirt = (dirt - loose) / (1 - loose)
        base = mix(base, mix(GRIME, DUST, tint), dirt)
    elif m == LAMP:
        c = lin('#2a2c2c') * np.ones_like(c)
        rough[:] = 0.30
        glow = np.ones(p.shape[1], F)
        base = c
    elif m == GLASS:
        base = lin('#0d1012') * np.ones_like(c)
        rough[:] = 0.24 + 0.05 * mid
    elif m in (SUIT, RUBBER):
        gum = np.ones(p.shape[1], F) if m == RUBBER else zone if zone is not None else np.zeros(p.shape[1], F)
        # Cloth: a dry, coarse weave of heavy thread that fades where it folds.
        glove = name.startswith('glove')
        s = 0.0036 if glove else 0.0050
        u, v = local[0] + local[1] + local[2], local[0] + local[1] - local[2]
        warp, weft = np.sin(u * F(2 * np.pi / s)), np.sin(v * F(2 * np.pi / s))
        knit = np.where(warp * weft > 0, np.abs(warp), np.abs(weft)).astype(F)
        tuck = thread = np.zeros(p.shape[1], F)
        if part.bone is None:
            turn, along, cords = limbs(p, body)
            row = np.sin(turn * cords * F(2 * np.pi))
            # Every second row is shifted by half a loop, as in a rib knit.
            loop = np.sin(along * F(2 * np.pi / 0.0085) + np.where(np.floor(turn * cords) % 2 > 0, F(np.pi), F(0)))
            knit = (0.72 * (0.5 + 0.5 * row) ** 0.7 + 0.28 * (0.5 + 0.5 * loop) * (0.5 + 0.5 * row)).astype(F)
            # Two flat seams run down every limb, each sewn on both sides.
            for at in (0.13, 0.62):
                off = (turn - F(at) + F(0.5)) % 1 - F(0.5)
                off = off * cords * F(0.0078)
                flat = 1 - step(0.0050, 0.0064, np.abs(off))
                knit = mix(knit, F(0.45), flat)
                tuck = np.maximum(tuck, 1 - step(0.0006, 0.0016, np.abs(off)))
                dash = step(-0.35, 0.05, np.sin(along * F(2 * np.pi / 0.0095)))
                thread = np.maximum(thread, (1 - step(0.0007, 0.0014, np.abs(np.abs(off) - F(0.0034)))) * dash)
        folds = noise(p, 0.030, 2, seed + 41, (2.6, 2.6, 0.8))
        cloth = lin('#363a3e' if glove else '#2c2f34') * np.ones_like(c) * (1 + 0.14 * big + 0.09 * mid + (0.22 if part.bone else 0.62) * (knit - F(0.6)))
        faded = step(0.10, 0.70, curv * 0.6 + wide * 0.5 + folds * 0.45 + fine * 0.2)
        cloth = mix(cloth, cloth * 1.4 + 0.006, faded)
        cloth = mix(cloth * (1 - 0.6 * tuck), lin('#77756d'), thread * 0.8)
        # Rubber: near black and dull, grey only where it bends and rubs.
        skin = lin('#212325' if glove else '#2b2d30' if name == 'bellows' else '#1f2123') * np.ones_like(c) * (1 + 0.10 * big)
        worn = step(0.40, 0.85, curv * 0.95 + fine * 0.3)
        skin = mix(skin, lin('#3e3e3d'), worn * 0.5)
        base = mix(cloth, skin, gum)
        rough = mix(0.93 - 0.04 * faded + 0.02 * mid, 0.84 + (0.08 if glove else 0) + 0.05 * mid + 0.08 * worn, gum)
        height = mix((0.00026 if glove else 0.00055) * knit + (0.0003 if glove else 0.00085) * folds - 0.0008 * tuck + 0.0004 * thread, (0.00016 * noise(p, 0.0017, 2, seed + 7) if glove else 0.00003 * noise(p, 0.003, 2, seed + 7)), gum)
        if getattr(part, 'stitch', None):
            # Heavy thread along both sides of the seam.
            t = part.stitch(local)
            along = np.arctan2(local[1] - F(0.026), local[2] - F(0.036)) * F(0.029)
            dash = step(-0.25, 0.15, np.sin(along * F(2 * np.pi / 0.0052)))
            sewn = (1 - step(0.0004, 0.0010, np.abs(t - F(0.0034)))) * dash * step(0.0075, 0.0095, local[2]) * (1 - gum)
            base = mix(base, lin('#6a665d'), sewn * 0.75)
            height = height + 0.0004 * sewn
        if zone is not None:
            # A pressed welt where the cloth is bonded to the rubber.
            welt = 1 - np.abs(zone * 2 - 1)
            height = height + 0.0006 * welt
        dirt = np.clip(hollow * 0.45 + low * step(-0.3, 0.7, big + mid * 0.5) * 0.45, 0, 0.8)
        base = mix(base, mix(GRIME, DUST, low * 0.7), dirt * 0.75)
        rough = mix(rough, 0.90, dirt)
    elif m == METAL:
        base = lin('#8f8b84') * np.ones_like(c) * (1 + 0.08 * big + 0.05 * mid)
        brushed = noise(local, 0.0012, 2, seed + 9, (1, 1, 14))
        metal[:] = 1
        rough[:] = 0.36 + 0.06 * mid + 0.06 * brushed
        height = 0.00001 * brushed
        dirt = np.clip(hollow * (0.9 + 0.4 * mid) + low * 0.25 * step(0, 0.8, big), 0, 0.92)
        base = mix(base, GRIME * 1.4, dirt)
        rough = mix(rough, 0.74, dirt)
        metal = 1 - dirt * 0.75
        if name.startswith('damp'):
            # A film of oil keeps the rod from flashing in the sun.
            base, rough = base * 0.60, rough + 0.12
    elif m == IRON:
        # Forged parts keep the skin of the hammer: dark, fine-grained, bright only where they strike.
        cast = noise(p, 0.0026, 3, seed + 9)
        base = lin('#6e6f6f' if name.startswith('ram') else '#393c3f' if name == 'sightlip' else '#5d5e5e') * np.ones_like(c) * (1 + 0.14 * big + 0.10 * mid + 0.08 * cast) * (1 - 0.4 * seam)
        # The skin is oxide, which takes light like a dull stone. So the part also shows in the dark, where metal has nothing to mirror.
        metal[:] = 0.30
        rough[:] = 0.52 + 0.06 * mid + 0.04 * cast
        height = 0.00006 * cast
        spot = step(-0.05, 0.45, noise(p, 0.050, 2, seed + 91) + 0.35 * (rub - 0.6))
        worn = step(0.62, 0.86, edge * 1.1 + wide * 0.5 + fine * 0.28 + mid * 0.24 - (1 - rub) * 0.30) * (0.22 + 0.78 * spot)
        base = mix(base, lin('#86827c'), worn)
        rough = mix(rough, 0.35, worn)
        metal = mix(metal, 1.0, worn)
        dirt = np.clip(hollow * 0.7, 0, 0.85)
        base = mix(base, GRIME, dirt)
        rough = mix(rough, 0.8, dirt)
        metal = metal * (1 - dirt * 0.7)
        if name == 'sightlip':
            # The face of the barrel is turned metal. At a grazing look it takes the light of the place, so the ring stands off the dark housing also in shade. The wall inside stays dark.
            face = step(-0.0030, -0.0012, sight_(body.frame('head').local(p)) + F(0.0010)) * (1 - 0.6 * dirt)
            base = mix(base, lin('#8b9093') * (1 + 0.06 * mid), face)
            rough = mix(rough, 0.40 + 0.04 * mid, face)
            metal = mix(metal, 0.85, face)
    if glow is None:
        glow = np.zeros(p.shape[1], F)
    return np.clip(base, 0, 1), np.clip(rough, 0.05, 1), np.clip(metal, 0, 1), np.clip(team, 0, 1), height, glow, loose


def bake(parts, body, size, ao, fine=2):
    """parts carry v, n, tan, uv (per vertex) and t. Returns base, normal, orm and mask images. Every texel is the mean of `fine` x `fine` samples, or grooves get saw teeth."""
    base, normal, orm, mask, filled = sample(parts, body, size * fine, ao, fine)
    if fine == 1:
        return base, normal, orm, mask, filled
    share = filled.astype(F).reshape(size, fine, size, fine).sum((1, 3))
    whole = np.maximum(share, 1)[..., None]
    mean = lambda a: (a * filled[..., None]).reshape(size, fine, size, fine, -1).sum((1, 3)) / whole
    normal = mean(normal)
    normal[share == 0] = (0, 0, 1)
    normal /= np.maximum(np.linalg.norm(normal, axis=2), 1e-6)[..., None]
    return mean(base), normal, mean(orm), mean(mask), share > 0


def backs(part, y, n):
    """1 where the face of a plate looks at the limb that it covers."""
    if not part.bone or part.bone.startswith('hand'):
        return np.zeros(y.shape[1], F)
    around = y.copy()
    if part.name.startswith('ram'):
        around -= ((np.array(part.lo) + np.array(part.hi)) / 2).reshape(3, 1).astype(F)
    if not part.name.startswith(('pauldron1', 'pauldron2', 'brow')):
        around[2] = 0
    far = np.sqrt((around * around).sum(0))
    return step(0.20, 0.45, -(around * n).sum(0) / np.maximum(far, F(0.02)))


def sample(parts, body, size, ao, fine):
    base = np.zeros((size, size, 3), F)
    normal = np.zeros((size, size, 3), F)
    normal[..., 2] = 1
    orm = np.zeros((size, size, 3), F)
    mask = np.zeros((size, size, 3), F)
    filled = np.zeros((size, size), bool)
    for q in parts:
        part = q['part']
        tri, bary = raster(q['uv'][q['t']], size)
        ys, xs = np.nonzero(tri >= 0)
        if not len(ys):
            continue
        t, w = q['t'][tri[ys, xs]], bary[ys, xs]
        blend = lambda a: (a[t] * w[:, :, None]).sum(1).astype(F)
        P, N = blend(q['v0']), blend(q['n0'])
        T, S = blend(q['tan0'][:, :3]), q['tan0'][t[:, 0], 3]
        N /= np.linalg.norm(N, axis=1)[:, None]
        T /= np.linalg.norm(T, axis=1)[:, None]
        frame = body.frame(part.bone) if part.bone else None
        x = P.T.astype(F)
        g = N.T.astype(F)
        if frame:
            x, g = frame.local(x), frame.r @ g
        y = x.copy()
        # Walk along the normal until the shape itself is met, also at the bottom of a groove that the light mesh does not have.
        left = np.arange(y.shape[1])
        for _ in range(16):
            d = evaluate(part.shape, y[:, left])
            y[:, left] -= g[:, left] * np.clip(d, -0.004, 0.004)
            left = left[np.abs(d) > 0.00012]
            if not len(left):
                break
        off = np.abs(evaluate(part.shape, y))
        hi, _ = gradient(part.shape, y, 0.00045)
        bad = (off > 0.0025) | ((hi * g).sum(0) < 0.05)
        hi[:, bad] = g[:, bad]
        bends = []
        for e in (0.0022, 0.0075):
            s = -6 * evaluate(part.shape, y)
            for a in range(3):
                o = np.zeros((3, 1), F)
                o[a] = e
                s += evaluate(part.shape, y + o) + evaluate(part.shape, y - o)
            bends.append(np.where(bad, 0, np.clip(s / F(e) * F(0.9), -1, 1)))
        world = (frame.r.T @ hi if frame else hi).T
        lit = part.glow(y) if part.glow else None
        zone = part.zone(P.T.astype(F)) if getattr(part, 'zone', None) else None
        shade = ao[ys // fine, xs // fine]
        near = None
        if part.mat == TEAM:
            near = [np.where(bad, 0, np.clip(v, 0, 1)).astype(F) for v in (1 - evaluate(part.shape, y + hi * F(0.010)) / F(0.010), 1 + evaluate(part.shape, y - hi * F(0.004)) / F(0.004))]
        c, rough, metal, team, height, glow, loose = paint(part, P.T.astype(F), y, world[:, 2].astype(F), bends[0], bends[1], shade, lit, zone, backs(part, y, hi), body, near)
        # The fine height becomes a normal through its slope along the texture axes.
        H = np.zeros((size, size), F)
        H[ys, xs] = height
        own = np.zeros((size, size), bool)
        own[ys, xs] = True
        e1 = q['uv'][q['t']]
        flat = np.abs(np.cross(e1[:, 1] - e1[:, 0], e1[:, 2] - e1[:, 0])).sum()
        real = np.linalg.norm(np.cross(q['v0'][q['t'][:, 1]] - q['v0'][q['t'][:, 0]], q['v0'][q['t'][:, 2]] - q['v0'][q['t'][:, 0]]), axis=1).sum()
        per = np.sqrt(flat / real) * size
        slope = []
        for dy, dx in ((0, 1), (1, 0)):
            ya, xa, yb, xb = np.minimum(ys + dy, size - 1), np.minimum(xs + dx, size - 1), np.maximum(ys - dy, 0), np.maximum(xs - dx, 0)
            ok = own[ya, xa] & own[yb, xb]
            slope.append(np.where(ok, (H[ya, xa] - H[yb, xb]) * 0.5 * per, 0))
        B = np.cross(N, T) * S[:, None]
        M = np.stack([T, B, N], 2)
        ts = np.linalg.solve(M.astype(np.float64), world[:, :, None].astype(np.float64))[:, :, 0]
        ts /= np.linalg.norm(ts, axis=1)[:, None]
        ts[:, 2] = np.maximum(ts[:, 2], 0.05)
        ts[:, 0] -= slope[0]
        ts[:, 1] -= slope[1]
        ts /= np.linalg.norm(ts, axis=1)[:, None]
        base[ys, xs], normal[ys, xs] = c.T, ts
        orm[ys, xs] = np.stack([shade, rough, metal], 1)
        mask[ys, xs] = np.stack([team, glow, loose], 1)
        filled[ys, xs] = True
    return base, normal, orm, mask, filled
