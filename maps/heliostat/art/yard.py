"""The floor of the plateau, and the course of the light that is burned into it."""
from works import *
from tower import GATES


def inside(x, y, z=0.05):
    """Whether something of the map stands here."""
    p = Vector((x, y, z))
    return any(all(p.dot(n) <= d + 1e-4 for n, d in s.planes) for s in place.solids if s.low.z < z < s.high.z and s.low.x <= x <= s.high.x and s.low.y <= y <= s.high.y)


def bare(outline):
    """Slabs that lie under a wall are left out."""
    c = sum((Vector((*p[:2], 0)) for p in outline), Vector((0, 0, 0))) / len(outline)
    return not all(inside(*(c + (Vector((*p[:2], 0)) - c) * 0.85)[:2]) for p in outline)


def near(at):
    """Sand collects along walls and rises in the corners. Where people run it is swept away."""
    close = 9.0
    for s in place.solids:
        if s.low.z < 0.3 < s.high.z and s.high.z > 0.5:
            dx, dy = max(s.low.x - at.x, 0, at.x - s.high.x), max(s.low.y - at.y, 0, at.y - s.high.y)
            if dx + dy < close:
                # The box is a first guess. The planes of the solid say the rest.
                close = min(close, max(max(at.x * n.x + at.y * n.y + 0.3 * n.z - d for n, d in s.planes), math.hypot(dx, dy)))
    return max(0.0, 0.7 * (1 - close / 0.7)), 0


def floors():
    names = [s for s in ('yard', 'dish/apron')]
    dim(place.skin('yard_bed', place.faces(*names, keep=level), 'joint', lift=-BED))
    # The slabs follow the circle of the Dish and the eight sides of the tower.
    ring = [compass(-i * 360 / HOURS, RIM + COURSES[-1], 0, DISH) for i in range(HOURS)]
    apron = [compass(-22.5 - i * 45, 8.9 / math.cos(math.pi / 8), 0, TOWER) for i in range(8)]
    from kiln import outline
    kiln = outline(5.8)
    out = [t for q in grid((-31.6, -17, 21.5, 28), (1.8, 0.9), bond=True) for s in beside(q, ring) for r in beside(s, apron) for t in beside(r, kiln)]
    p = Part('yard_paving')
    for q in out:
        if bare(q):
            stone(p, q, 'paving')
    quiet(tones(p.object(), near, 0.26, rng))
    # Two courses of long stones follow the tower.
    p = Part('tower_apron')
    for k in range(8):
        for r0, r1, n in ((7.5, 8.2, 3), (8.2, 8.9, 4)):
            rows = []
            for r in (r0, r1):
                m, half = side(k, r)
                rows.append([m @ Vector((-half + 2 * half * j / n, 0, 0)) for j in range(n + 1)])
            for j in range(n):
                q = [rows[0][j], rows[0][j + 1], rows[1][j + 1], rows[1][j]]
                q = [Vector((*v[:2], 0)) for v in q]
                for r in beside(q if area(q).z > 0 else q[::-1], ring):
                    if bare(r):
                        stone(p, r, 'limestone')
    quiet(tones(p.object(), near, 0.2, rng))
    throat()


def throat():
    """The floor of the hearth: dark stone in rings around the light, with iron between them. The last ring ends at the eight walls."""
    p = Part('throat_floor')
    for r0, r1, n in ((0.0, 1.1, 1), (1.1, 2.5, 8), (2.5, 3.97, 16), (4.03, 5.3, 16), (5.3, 6.1, 24)):
        if n == 1:
            flagstones(p, [[compass(-i * 15, r1, 0, TOWER) for i in range(24)]], 0, 'limestone', rng=rng, gap=0.012)
            continue
        for i in range(n):
            a, b = -i * 360 / n, -(i + 1) * 360 / n
            steps = max(2, 48 // n)
            line = lambda r: [compass(a + (b - a) * t / steps, r if r < 5.5 else r / math.cos(math.radians((a + (b - a) * t / steps + 22.5) % 45 - 22.5)), 0, TOWER) for t in range(steps + 1)]
            inner, outer = line(r0), line(r1)
            q = [Vector((*v[:2], 0)) for v in outer + inner[::-1]]
            p.slab([(v.x, v.y) for v in shrink(q, 0.008)], 0.05, move(0, 0, -0.025 - rng.uniform(0, 0.002)), 'paving', 0.007, back=False)
    band(p, TOWER, LIGHT, 0.05, 0.0, 'steel_dark')
    # Three broad stones lie in every gate.
    for k, wide in GATES.items():
        m, _ = side(k, 1)
        for j in range(3):
            x0, x1 = -wide / 2 + wide * j / 3, -wide / 2 + wide * (j + 1) / 3
            q = [m @ Vector((x, 0, r - 1)) for x, r in ((x0, 6.1), (x1, 6.1), (x1, 7.5), (x0, 7.5))]
            stone(p, q if area(q).z > 0 else q[::-1], 'limestone')
    quiet(tones(p.object(), lambda at: (0.35 + 0.4 * max(0, 1 - (at - TOWER).length / 3.0), 0), 0.5, rng))


def stone(p, outline, mat, top=0.0):
    """One slab of a floor, also one that is hollow on one side."""
    p.slab([(v.x, v.y) for v in shrink(outline, 0.008)], 0.05, move(0, 0, top - 0.025 - rng.uniform(0, 0.0025)), mat, 0.007, back=False)


def shrink(outline, d):
    """Moves every side of an outline in, also of one that is hollow on one side."""
    out, n = [], len(outline)
    for i in range(n):
        a, b, c = outline[i - 1], outline[i], outline[(i + 1) % n]
        u, v = (b - a).normalized(), (c - b).normalized()
        nu, nv = Vector((-u.y, u.x, 0)), Vector((-v.y, v.x, 0))
        k = nu + nv
        out.append(b + k / max(k.length_squared / 2, 0.3) * d)
    return out


def band(p, at, r, wide, z, mat, sides=64, proud=0.0):
    """A flat ring that lies flush in a floor."""
    e = 0.006
    p.lathe([(r + wide / 2, z - 0.03), (r + wide / 2, z + proud - e), (r + wide / 2 - e, z + proud), (r - wide / 2 + e, z + proud), (r - wide / 2, z + proud - e), (r - wide / 2, z - 0.03)],
            Matrix.Translation((at.x, at.y, 0)), mat, sides, exact=True)


# The burned line

WIDE = 0.98


def ribbon(name, points, top, closed=False, scale=1.0):
    """A strip of burned floor along points on the ground, seen from above. It bends where the floor bends."""
    quads, uvs, run = [], [], rng.uniform(0, 4)
    cross = 4
    rows = []
    n = len(points)
    for i, p in enumerate(points):
        a, b = points[i - 1] if i or closed else p, points[(i + 1) % n] if i < n - 1 or closed else p
        d = (b - a); d.z = 0; d.normalize()
        s = Vector((-d.y, d.x, 0))
        if i:
            run += (p - points[i - 1]).length
        row = []
        for j in range(cross + 1):
            t = j / cross - 0.5
            q = p + s * t * WIDE * scale
            z, normal = place.ground(q.x, q.y, top(q) if callable(top) else top)
            row.append(((q.x + normal.x * 0.005, q.y + normal.y * 0.005, z + normal.z * 0.005), (run / scale, (t + 0.5))))
        rows.append(row)
    if closed:
        end = run + (points[0] - points[-1]).length
        # The picture repeats every four metres. A closed ring has to end where it began.
        whole = max(1, round((end - rows[0][0][1][0] * scale) / 4 / scale)) * 4
        first, long = rows[0][0][1][0], end / scale - rows[0][0][1][0]
        rows = [[(v, (first + (u - first) * whole / long, w)) for v, (u, w) in row] for row in rows]
        rows.append([(v, (u + whole, w)) for v, (u, w) in rows[0]])
    for r0, r1 in zip(rows, rows[1:]):
        for j in range(cross):
            q = [r0[j], r1[j], r1[j + 1], r0[j + 1]]
            if max(v[0][2] for v in q) - min(v[0][2] for v in q) > 0.4:
                continue
            quads.append([v[0] for v in reversed(q)])
            uvs.append([v[1] for v in reversed(q)])
    return sheet(name, quads, 'decal_burn', uvs) if quads else None


def course():
    marks = {name[6:]: flip(m['at']) for name, m in place.level['marks'].items() if name.startswith('track/')}
    for a, b in LINES:
        p, q = marks[a], marks[b]
        if (p - q).xy.length < 0.5:
            continue
        n = max(2, math.ceil((q - p).length / 0.25))
        points = [p.lerp(q, i / n) for i in range(n + 1)]
        ribbon('burn', points, lambda v, p=p, q=q: p.lerp(q, max(0, min(1, (v - p).xy.dot((q - p).xy) / (q - p).xy.length_squared))).z + 0.35)
    # Where the light rests it has burned its edge.
    for name in ('dish', 'lip', 'crown', 'kiln'):
        c = marks[name]
        ribbon('burn_ring', [compass(i * 5, LIGHT, 0, c) for i in range(72)], c.z + 0.35, True, 0.55)


def needles():
    """Brass in the course of the light and on the upper round: a row of needles, each like the needle of a compass. The half towards the light
    catches the sun, see gleam.ts, which knows the same lines and the same numbers."""
    half, wide, pitch, clear = 0.34, 0.055, 1.05, 2.1
    marks = {name[6:]: flip(m['at']) for name, m in place.level['marks'].items() if name.startswith('track/')}
    p, ways = Part('needles'), []
    for a, b in LINES:
        u, v = marks[a], marks[b]
        d = (v - u).normalized()
        ways.append((u + d * (clear if a in SUNS else 0), v - d * (clear if b in SUNS else 0)))
    ways = [(a, b, pitch) for a, b in ways]
    # The rows beside the course of the light come from layout.ts, point by point.
    rows = {}
    for name, m in place.level['marks'].items():
        if name.startswith('way/'):
            i, k = map(int, name[4:].split('/'))
            rows.setdefault(i, {})[k] = flip(m['at']), m['size'][0]
    for row in rows.values():
        ways += [(row[k][0], row[k + 1][0], row[k][1]) for k in range(len(row) - 1)]
    brass = p._slot('brass_brushed')
    for a, b, pitch in ways:
        flat_ = (b - a).xy.length
        n = max(1, math.floor(flat_ / pitch + 0.5))
        for i in range(n):
            at = a.lerp(b, (i + 0.5) / n)
            z, normal = place.ground(at.x, at.y, at.z + 0.35)
            # Nothing hangs in the air at the draught.
            if abs(z - at.z) > 0.12:
                continue
            # The stones of the long ramp stand out of it.
            z += 0.018 if normal.z < 0.999 and at.x < 4 and -24 < at.y < -13 else 0
            x = (b - a) - normal * (b - a).dot(normal)
            m = Matrix((x.normalized(), normal.cross(x.normalized()), normal)).transposed().to_4x4()
            m.translation = Vector((at.x, at.y, z))
            p.slab([(-half - 0.05, 0), (0, -wide - 0.025), (half + 0.05, 0), (0, wide + 0.025)], 0.01, m @ move(0, 0, 0.001), 'steel_dark', 0, back=False)
            # Four facets that meet in a low ridge.
            rim = [(half, 0), (0, wide), (-half, 0), (0, -wide)]
            for (x0, y0), (x1, y1) in zip(rim, rim[1:] + rim[:1]):
                points = ((x0, y0, 0.0065), (x1, y1, 0.0065), (0, 0, 0.0125))
                p._face([p.bm.verts.new(m @ Vector(q)) for q in points], [(q[0], q[1]) for q in points], brass)
    p.object()


# The stations with the sun of the builders in their middle.
SUNS = ('dish', 'crown', 'kiln')

# track.lines of plan.ts, from place to place.
LINES = (
    ('dish', 'dish/south foot'), ('dish/south foot', 'dish/south'), ('dish/south', 'tower/north'), ('tower/north', 'throat'),
    ('dish', 'dish/east foot'), ('dish/east foot', 'dish/east'), ('dish/east', 'lane'), ('lane', 'lip'),
    ('dish', 'dish/west foot'), ('dish/west foot', 'dish/west'), ('dish/west', 'kiln/north'), ('kiln/north', 'kiln'),
    ('throat', 'tower/east'), ('tower/east', 'lip'), ('throat', 'tower/south'), ('tower/south', 'draught foot'), ('draught top', 'crown'),
    ('throat', 'tower/west'), ('tower/west', 'kiln'), ('draught foot', 'lip'), ('kiln', 'kiln/south'), ('kiln/south', 'yard/west'), ('yard/west', 'draught foot'),
)


def vents():
    """Round grilles in the floor under every column of air. scenery.ts lets the dust rise from them."""
    p = Part('vents')
    for name, m in place.level['marks'].items():
        if not name.startswith('vent/') or m['at'][1] < -1:
            continue
        at, r = flip(m['at']), m['size'][0]
        f = Matrix.Translation(at)
        p.lathe([(r, -0.01), (r, 0.012), (r - 0.02, 0.018), (r - 0.17, 0.018), (r - 0.18, 0.004), (0, 0.004)], f, 'steel_dark', 48, exact=True)
        p.lathe([(r - 0.16, 0.012), (r - 0.16, 0.022), (r - 0.2, 0.022), (r - 0.2, 0.004)], f, 'brass_brushed', 48, exact=True)
        for i in range(1, 12):
            x = -r + 0.18 + (2 * r - 0.36) * i / 12
            p.box((0.05, 2 * math.sqrt(max((r - 0.19) ** 2 - x * x, 0.01)), 0.014), (x, 0, 0.011), 'steel_tread', 0.003, f, skip='-z -y +y')
        for i in range(16):
            stud(p, compass(i * 22.5, r - 0.09, 0.018, at), Z, 0.04, 'steel_dark')
    p.object()


def build():
    floors()
    vents()
    course()
    needles()
