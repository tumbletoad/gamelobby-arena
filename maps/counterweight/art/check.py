"""Compares what one sees with what one can touch. From every place where somebody can stand, rays go out at the knee and at the chest.
A surface that nobody can touch looks like a wall and is none, and a wall without a surface stops people in the open. Both are listed by part."""
import math
import bpy
import numpy as np
from mathutils import Vector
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
        a, an, ai, ad = art.ray_cast(o, d, FAR)
        b, bn, bi, bd = solid.ray_cast(o, d, FAR)
        if a is None and b is None:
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
