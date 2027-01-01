"""Compares what one sees with what one can touch. From every place where somebody can stand, rays go out at the knee and at the chest.
A surface that nobody can touch looks like a wall and is none, and a wall without a surface stops people in the open. Both are listed by part.
And it looks for what hangs in the air: every piece must be held by another one down to the walls, and every rope and rod must end at something."""
import math
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

FAR, SLACK = 14.0, 0.09
SMALL = ('decal', 'lamp', 'sign', 'leak', 'rust', 'fill')                 # paint and lamps are nothing to run into


def seen(names):
    """All still meshes in one tree, and the part of every triangle."""
    verts, tris, owner = [], [], []
    base = 0
    for ob in bpy.context.scene.objects:
        if ob.type != 'MESH' or ob.get('moves') or ob.hide_render:
            continue
        name = ob.get('part') or ob.name.split('.')[0]
        if name.startswith(SMALL):
            continue
        me = ob.data
        me.calc_loop_triangles()
        co, index = np.empty(len(me.vertices) * 3), np.empty(len(me.loop_triangles) * 3, dtype=np.int64)
        me.vertices.foreach_get('co', co)
        me.loop_triangles.foreach_get('vertices', index)
        m = np.array(ob.matrix_world)
        co = co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
        index = index.reshape(-1, 3)
        low, high = co[index].min(axis=1), co[index].max(axis=1)
        keep = (low[:, 2] < 8) & (high[:, 2] > -6)
        verts.append(co)
        tris.append(index[keep] + base)
        owner += [len(names)] * int(keep.sum())
        names.append(name)
        base += len(co)
    return BVHTree.FromPolygons(np.concatenate(verts).tolist(), np.concatenate(tris).tolist(), all_triangles=True), owner


def touched(place, names):
    verts, polys, owner = [], [], []
    for s in place.solids:
        if s.name.startswith('clip'):
            continue
        for _, poly in s.sides:
            polys.append(range(len(verts), len(verts) + len(poly)))
            verts += [tuple(p) for p in poly]
            owner.append(len(names))
        names.append(s.name)
    return BVHTree.FromPolygons(verts, [tuple(p) for p in polys]), owner


def stands(place, solid):
    """Feet of somebody, on every floor that has room for them."""
    out = set()

    def room(x, y, z):
        """A body stands there, and not in a wall or a pier."""
        for s in place.solids:
            if s.name.startswith('clip') or not (s.low.z < z + 1.7 and s.high.z > z + 0.4):
                continue
            if all(d - n.x * x - n.y * y - n.z * (z + 0.9) > (-0.35 if abs(n.z) < 0.5 else 0) for n, d in s.planes):
                return False
        return True
    for i in range(-23, 24):
        for j in range(-9, 10):
            x, y = i * 1.5 + 0.2, j * 1.5 + 0.1
            for top in (12.0, 4.0, -0.6):
                z, n = place.ground(x, y, top)
                if n.z > 0.7 and -5.5 < z < 7 and not solid.ray_cast(Vector((x, y, z + 0.1)), Vector((0, 0, 1)), 1.7)[0] and room(x, y, z):
                    out.add((x, y, round(z, 3)))
    return sorted(out)


def run(place):
    art_names, names = [], []
    art, art_of = seen(art_names)
    solid, solid_of = touched(place, names)
    found = {}

    def note(kind, name, by, at, feet):
        k = found.setdefault((kind, name), [0, 0.0, None, None])
        k[0] += 1
        if by > k[1]:
            k[1], k[2], k[3] = by, at, feet

    def differ(o, d):
        # The picture is followed further than the solid, so a thing behind bars at the end of the way is not taken for a hole.
        a, an, ai, ad = art.ray_cast(o, d, FAR + 8)
        b, bn, bi, bd = solid.ray_cast(o, d, FAR)
        if b is None and (a is None or ad > FAR):
            return None
        if b is None or (a is not None and ad < bd):
            by, kind, name, at = (FAR if b is None else bd - ad) * abs(an.dot(d)), 'looks solid', art_names[art_of[ai]], a
        else:
            by, kind, name, at = (FAR if a is None else ad - bd) * abs(bn.dot(d)), 'stops unseen', names[solid_of[bi]], b
        return (kind, name, by, at) if by > SLACK else None
    feet = stands(place, solid)
    for x, y, z in feet:
        rays = [(h, (math.cos(a), math.sin(a), 0)) for h in (0.45, 1.3) for a in (math.pi * 2 * (k + 0.37) / 24 for k in range(24))] + [(0.6, (0, 0, -1))]
        for h, d in rays:
            d = Vector(d)
            side = Vector((-d.y, d.x, 0)) if abs(d.z) < 0.5 else Vector((1, 0, 0))
            up = Vector((0, 0, 1)) if abs(d.z) < 0.5 else Vector((0, 1, 0))
            # A single ray slips through a joint or past a corner. Three side by side do not.
            least = None
            for s, t in ((0, 0), (0.07, 0.05), (-0.06, 0.09)):
                one = differ(Vector((x, y, z + h)) + side * s + up * t, d)
                if one is None or (least and one[0] != least[0]):
                    least = None
                    break
                if least is None or one[2] < least[2]:
                    least = one
            if least:
                note(*least, (x, y, z))
    print(f'[check] {len(feet)} places')
    for (kind, name), (n, by, at, foot) in sorted(found.items(), key=lambda i: -i[1][0]):
        print(f'[check] {kind:12} {n:5} rays  {by:5.2f} m  {name}  at {at.x:.1f} {at.y:.1f} {at.z:.1f} from {foot[0]:.1f} {foot[1]:.1f} {foot[2]:.1f}')


def way_up(place):
    """Does the way up stand in the picture? From every floor below the head somebody looks into twelve directions, as wide as the game shows them.
    A mark counts when nothing stands before it, when it is near enough to be read and not seen from the edge."""
    from ways import marks
    from works import HALVES, HEAD
    art, _ = seen([])
    solid, _ = touched(place, [])
    spots = [(h.m @ at, h.m.to_3x3() @ n if n else None, far) for h in HALVES for at, n, far in dict.fromkeys((tuple(a), tuple(n) if n else None, far) for a, n, far in marks) for at, n in ((Vector(at), Vector(n) if n else None),)]
    wide, tall, turns = math.radians(48), math.radians(31), 12
    areas = {}
    for x, y, z in stands(place, solid):
        if z > HEAD - 0.3:
            continue
        eye, views, found = Vector((x, y, z + 1.62)), [False] * turns, 0
        for at, n, far in spots:
            way = at - eye
            long = way.length
            if long > far or long < 0.4 or (n and -way.dot(n) < 0.3 * long) or abs(math.atan2(way.z, math.hypot(way.x, way.y))) > tall:
                continue
            hit = art.ray_cast(eye, way / long, long - 0.05)[0]
            if hit and (hit - at).length > 0.3:
                continue
            found += 1
            a = math.atan2(way.y, way.x)
            for k in range(turns):
                if abs((a - math.tau * k / turns + math.pi) % math.tau - math.pi) < wide:
                    views[k] = True
        u = abs(x)
        area = 'winch floor' if u < 12 and z > -0.3 else 'tunnel' if u < 12 and z < -4.9 else 'front of the sump' if u < 16.4 and z < -4.9 else 'around the deck' if z < -4.9 else 'ramps and landings'
        areas.setdefault(area, []).append((sum(views), found, x, y, z, ''.join('+' if v else '-' for v in views)))
    for area, all_ in areas.items():
        full = sum(1 for a in all_ if a[0] == turns)
        print(f'[way up] {area:20} {len(all_):4} places, none without a mark: {all(a[1] for a in all_)}, every direction {full}, {100 * sum(a[0] for a in all_) / turns / len(all_):.0f}% of all views')
        for v, n, x, y, z, line in sorted(all_)[:7]:
            print(f'[way up]    {v:2} of {turns}  {line}  at {x:.1f} {y:.1f} {z:.1f}')


ends = []                                                               # part, both ends in its own axes, radius, and the mark on its faces
TOUCH = 0.015


def record():
    """Remembers the ends of all ropes, rods and pipes while the parts are built. Ropes and straps hold nothing up."""
    from lib.mesh import Part
    import deck
    tube, strap = Part.tube, deck.strap

    def mark(p, what, build):
        layer = p.bm.faces.layers.int.get('line') or p.bm.faces.layers.int.new('line')
        old = len(p.bm.faces)
        build()
        p.bm.faces.ensure_lookup_table()
        for i in range(old, len(p.bm.faces)):
            p.bm.faces[i][layer] = what

    def one(self, points, r, *more, **named):
        closed = named.get('closed', len(more) > 4 and more[4])
        pts = [Vector(q) for q in points]
        if not closed:
            ends.append((self.name, [(self.frame @ pts[0], (self.frame.to_3x3() @ (pts[0] - pts[1])).normalized()),
                                     (self.frame @ pts[-1], (self.frame.to_3x3() @ (pts[-1] - pts[-2])).normalized())], r, len(ends) + 1))
        mark(self, -10 ** 6 if closed else len(ends) * (1 if r < 0.06 else -1), lambda: tube(self, points, r, *more, **named))
    Part.tube = one
    deck.strap = lambda p, *more: mark(p, 10 ** 6, lambda: strap(p, *more))


def pieces(objects):
    """Triangles of these objects, and for each of them its piece, the smallest thing that holds together by itself."""
    co_, tri_, piece_, line_, who = [], [], [], [], []
    base = count = 0
    for o, ob in enumerate(objects):
        me = ob.data
        me.calc_loop_triangles()
        nv, nt = len(me.vertices), len(me.loop_triangles)
        co, tri, face = np.empty(nv * 3), np.empty(nt * 3, np.int64), np.empty(nt, np.int64)
        me.vertices.foreach_get('co', co)
        me.loop_triangles.foreach_get('vertices', tri)
        me.loop_triangles.foreach_get('polygon_index', face)
        tri = tri.reshape(-1, 3)
        line = np.zeros(len(me.polygons), np.int32)
        if 'line' in me.attributes:
            me.attributes['line'].data.foreach_get('value', line)
        label = np.arange(nv)
        while True:
            least = label[tri].min(axis=1)
            new = label.copy()
            np.minimum.at(new, tri.ravel(), np.repeat(least, 3))
            new = new[new]
            if (new == label).all():
                break
            label = new
        m = np.array(ob.matrix_world)
        co_.append(co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
        tri_.append(tri + base)
        names, piece = np.unique(label[tri[:, 0]], return_inverse=True)
        piece_.append(piece + count)
        line_.append(line[face])
        who += [ob] * len(names)
        base, count = base + nv, count + len(names)
    return np.concatenate(co_), np.concatenate(tri_), np.concatenate(piece_), np.concatenate(line_), who


def loose(objects, label):
    co, tri, piece, line, who = pieces(objects)
    n = len(who)
    tree = BVHTree.FromPolygons(co.tolist(), tri.tolist(), all_triangles=True)
    soft = np.zeros(n, bool)
    soft[piece[line > 0]] = True
    pairs = set()
    hits = np.array(tree.overlap(tree), np.int64).reshape(-1, 2)
    hits = piece[hits]
    pairs.update(map(tuple, np.unique(hits[hits[:, 0] != hits[:, 1]], axis=0).tolist()))
    of = np.full(len(co), -1)
    of[tri.ravel()] = np.repeat(piece, 3)
    piece_list = piece.tolist()
    for v, own in zip(co.tolist(), of.tolist()):
        if own >= 0:
            for _, _, i, _ in tree.find_nearest_range(v, TOUCH):
                if piece_list[i] != own:
                    pairs.add((own, piece_list[i]))
    up = list(range(n))

    def root(a):
        while up[a] != a:
            up[a] = up[up[a]]
            a = up[a]
        return a
    for a, b in pairs:
        if not soft[a] and not soft[b]:
            up[root(a)] = root(b)
    low, high = np.full((n, 3), 1e9), np.full((n, 3), -1e9)
    for k in range(3):
        np.minimum.at(low, piece, co[tri[:, k]])
        np.maximum.at(high, piece, co[tri[:, k]])
    groups = {}
    for i in range(n):
        if not soft[i]:
            groups.setdefault(root(i), []).append(i)
    # How far every group is from the next thing that could hold it. A thin plate a finger before a wall is a plate on a wall.
    ground, points, found = max(groups, key=lambda g: len(groups[g])), {}, []
    group = [None if soft[i] else root(i) for i in range(n)]
    for t, own in zip(tri.tolist(), piece_list):
        if group[own] in (None, ground):
            continue
        # Along the edges as well: two bars may cross without a corner of one near the other.
        for a, b in ((co[t[0]], co[t[1]]), (co[t[1]], co[t[2]]), (co[t[2]], co[t[0]])):
            steps = min(40, int(np.linalg.norm(b - a) / 0.05) + 1)
            points.setdefault(group[own], []).extend((a + (b - a) * k / steps).tolist() for k in range(steps))
    for g, m in groups.items():
        if g == ground:
            continue
        gap = 1.0
        for v in points[g][::max(1, len(points[g]) // 6000)]:
            for _, _, i, d in tree.find_nearest_range(v, gap):
                if d < gap and group[piece_list[i]] not in (None, g):
                    gap = d
        found.append((gap, g, m))
    for gap, g, m in sorted(found, key=lambda f: -f[0])[:40]:
        if gap > 0.02:
            print(f'[loose] {who[m[0]].name:14} {len(m):4} pieces, {gap * 100:.1f} cm from anything that could hold them, at {" ".join(f"{q:.2f}" for q in low[m].min(axis=0))} to {" ".join(f"{q:.2f}" for q in high[m].max(axis=0))}')
    # The ends of lines. One may run on into what holds it, so somebody also looks back from the end.
    marks, bad, all_ = {}, 0, 0
    tips = [tuple(round(q, 2) for q in ob.matrix_world @ at) for ob in objects for part, both_, _, _ in ends if part == (ob.get('part') or ob.name.split('.')[0]) for at, _ in both_]
    for i, k in zip(piece_list, line.tolist()):
        if k and abs(k) < 10 ** 6:
            marks.setdefault((who[i].name, abs(k)), set()).add(i)
    for ob in objects:
        name = ob.get('part') or ob.name.split('.')[0]
        for part, both_, r, k in ends:
            own = marks.get((ob.name, k))
            if part != name or not own:
                continue
            for at, out in both_:
                at, out = ob.matrix_world @ at, ob.matrix_world.to_3x3() @ out
                all_ += 1
                near = [d for _, _, i, d in tree.find_nearest_range(at, 1.0) if piece_list[i] not in own]
                if near and min(near) < r + 0.03 or tips.count(tuple(round(q, 2) for q in at)) > 1:
                    continue
                o, left, held = at - out * 1.2, 1.2 + 0.03, False
                while left > 0:
                    hit, _, i, d = tree.ray_cast(o, out, left)
                    if hit is None:
                        break
                    if piece_list[i] not in own:
                        held = True
                        break
                    o, left = hit + out * 0.001, left - d - 0.001
                if not held:
                    bad += 1
                    print(f'[loose] {name:14} a line of radius {r} ends in the air at {at.x:.2f} {at.y:.2f} {at.z:.2f}, {f"{min(near):.2f} m from anything" if near else "a metre from anything"}')
    print(f'[loose] {label}: {n} pieces, {len(found)} groups touch nothing, {sum(f[0] > 0.02 for f in found)} of them by more than 2 cm. {all_} ends of ropes, rods and pipes, {bad} in the air')


def hangs():
    """Everything in its place, and each moving part by itself. A rope is stretched by the game, so it is no part of this."""
    whole, alone = [], []
    for ob in bpy.context.scene.objects:
        name = ob.get('part') or ob.name.split('.')[0]
        if ob.type != 'MESH' or name.startswith(SMALL) or name in ('rope', 'cord'):
            continue
        (alone if ob.get('moves') and name not in ('great', 'frame', 'under') else whole).append(ob)
        if name in ('frame', 'under'):                                  # the game stands the other one
            twin = bpy.data.objects.new(name, ob.data)
            twin.matrix_world = Matrix.Rotation(math.pi, 4, 'Z') @ ob.matrix_world
            whole.append(twin)
    loose(whole, 'the place')
    for ob in alone:
        more = []
        if ob.name == 'deck':                                           # its ropes, for the clamps on them
            more.append(bpy.data.objects.new('rope', bpy.data.objects['rope'].data))
            more[0].matrix_world = Matrix.Translation((0, 0, 16.1)) @ Matrix.Diagonal((1, 1, 14, 1))
        loose([ob, *more], ob.name)
