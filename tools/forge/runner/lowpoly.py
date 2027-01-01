"""From shapes to the light game mesh: decimation, hidden face removal, charts and packing."""
import heapq
import numpy as np
import bpy
from mathutils.bvhtree import BVHTree
import sdf


def to_blender(name, v, f):
    me = bpy.data.meshes.new(name)
    n = f.shape[1]
    me.vertices.add(len(v))
    me.vertices.foreach_set('co', np.asarray(v, np.float32).ravel())
    me.loops.add(f.size)
    me.loops.foreach_set('vertex_index', np.asarray(f, np.int32).ravel())
    me.polygons.add(len(f))
    me.polygons.foreach_set('loop_start', np.arange(0, f.size, n, dtype=np.int32))
    me.update(calc_edges=True)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def drop(ob):
    me = ob.data
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)


def triangles(me):
    me.calc_loop_triangles()
    v = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', v)
    t = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get('vertices', t)
    return v.reshape(-1, 3), t.reshape(-1, 3)


def decimate(v, f, count, loose=None):
    """Collapse edges until about `count` triangles are left. With `loose`, a flag per vertex, only edges between those go."""
    have = len(f) * (f.shape[1] - 2)
    if have <= count:
        ob = to_blender('d', v, f)
        out = triangles(ob.data)
        drop(ob)
        return out
    ob = to_blender('d', v, f)
    m = ob.modifiers.new('d', 'DECIMATE')
    m.ratio = count / have
    m.use_collapse_triangulate = True
    if loose is not None:
        ob.vertex_groups.new(name='loose').add(np.nonzero(loose)[0].tolist(), 1.0, 'REPLACE')
        m.vertex_group = 'loose'
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    v2, t2 = triangles(me)
    ev.to_mesh_clear()
    drop(ob)
    return v2, t2


def compact(v, t):
    used, inv = np.unique(t, return_inverse=True)
    return v[used], inv.reshape(-1, 3)


def face_normals(v, t):
    n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    a = np.linalg.norm(n, axis=1)
    return n / np.maximum(a, 1e-12)[:, None], a * 0.5


# Places on a triangle to look out from, as shares of its corners. Small ones need only the first.
SPOTS = np.array([[1, 1, 1], [8, 1, 1], [1, 8, 1], [1, 1, 8], [5, 5, 1], [1, 5, 5], [5, 1, 5]], float)
SPOTS /= SPOTS.sum(1)[:, None]


def hidden(v, t, solid, reach=0.30, rays=20):
    """True for triangles from which no direction leaves the solid (another mesh) within `reach`."""
    tree = BVHTree.FromPolygons(solid[0].tolist(), solid[1].tolist())
    n, _ = face_normals(v, t)
    c = np.einsum('sk,nkj->nsj', SPOTS, v[t]) + n[:, None] * 0.0006
    i = np.arange(rays) + 0.5
    z = 0.12 + 0.88 * i / rays
    a = np.pi * (1 + 5 ** 0.5) * i
    r = np.sqrt(np.maximum(1 - z * z, 0))
    dirs = np.stack([r * np.cos(a), r * np.sin(a), z], 1)
    up = np.where(np.abs(n[:, 2:3]) < 0.9, [[0, 0, 1.0]], [[1.0, 0, 0]])
    x = np.cross(up, n)
    x /= np.maximum(np.linalg.norm(x, axis=1), 1e-12)[:, None]
    y = np.cross(n, x)
    out = np.ones(len(t), bool)
    cast = tree.ray_cast
    for k in range(len(t)):
        w = (dirs[:, 0:1] * x[k] + dirs[:, 1:2] * y[k] + dirs[:, 2:3] * n[k]).tolist()
        out[k] = not any(cast(o, d, reach)[0] is None for o in c[k].tolist() for d in w)
    return out


def beside(t, seen):
    """True for triangles that share an edge with a seen one. A long one may show at an end that no sample falls on."""
    on = np.zeros(t.max() + 1, bool)
    on[t[seen]] = True
    return on[t].sum(1) > 1


def strays(v, t, solid, points, reach=0.004):
    """How many of `points` that can be seen lie further than `reach` from the mesh: holes, or edges cut off."""
    tree = BVHTree.FromPolygons(v.tolist(), t.tolist())
    far = [i for i, p in enumerate(points[0].tolist()) if tree.find_nearest(p, 0.05)[0] is None or tree.find_nearest(p, 0.05)[3] > reach]
    if not far:
        return points[0][:0]
    p, n = points[0][far], points[1][far]
    # A small triangle in the surface stands for each point, so the same test tells whether it can be seen.
    x = np.cross(n, np.where(np.abs(n[:, 2:3]) < 0.9, [[0, 0, 1.0]], [[1.0, 0, 0]]))
    x /= np.linalg.norm(x, axis=1)[:, None]
    y = np.cross(n, x)
    k = 0.0005
    corners = np.stack([p + x * k, p - x * k * 0.5 + y * k * 0.87, p - x * k * 0.5 - y * k * 0.87], 1)
    return p[~hidden(corners.reshape(-1, 3), np.arange(len(p) * 3).reshape(-1, 3), solid)]


def rim(t):
    """Vertices on open edges."""
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=1)
    e, n = np.unique(e, axis=0, return_counts=True)
    return np.unique(e[n == 1])


def crumbs(v, t, share=0.008):
    """True for triangles in loose pieces smaller than `share` of the part."""
    root = np.arange(len(v))

    def find(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i
    for a, b, c in t.tolist():
        a, b, c = find(a), find(b), find(c)
        root[b] = a
        root[find(c)] = find(a)
    piece = np.array([find(i) for i in t[:, 0].tolist()])
    _, area = face_normals(v, t)
    size = np.bincount(piece, area, len(v))
    return size[piece] < share * area.sum()


def charts(v, t, cone=66.0, small=0.035):
    """Groups triangles into patches that unfold well. Returns a chart index per triangle."""
    n, area = face_normals(v, t)
    m = len(t)
    edge = {}
    near = [[] for _ in range(m)]
    for i, tri in enumerate(t.tolist()):
        for a, b in ((0, 1), (1, 2), (2, 0)):
            k = (tri[a], tri[b]) if tri[a] < tri[b] else (tri[b], tri[a])
            j = edge.pop(k, None)
            if j is None:
                edge[k] = i
            else:
                w = float(np.linalg.norm(v[k[0]] - v[k[1]]))
                near[i].append((j, w))
                near[j].append((i, w))
    chart = np.full(m, -1)
    lim = np.cos(np.radians(cone))
    count = 0
    axis = []
    for seed in np.argsort(-area):
        if chart[seed] >= 0:
            continue
        s = n[seed] * area[seed]
        chart[seed] = count
        heap = [(1 - float(n[j] @ n[seed]), j) for j, _ in near[seed] if chart[j] < 0]
        heapq.heapify(heap)
        while heap:
            c, j = heapq.heappop(heap)
            if chart[j] >= 0:
                continue
            u = s / max(np.linalg.norm(s), 1e-12)
            if n[j] @ u < lim:
                continue
            chart[j] = count
            s = s + n[j] * area[j]
            for q, _ in near[j]:
                if chart[q] < 0:
                    heapq.heappush(heap, (1 - float(n[q] @ u), q))
        axis.append(s)
        count += 1
    # Small patches join the neighbour they share most border with.
    total = area.sum()
    size = np.bincount(chart, area, count)
    for _ in range(4):
        order = np.argsort(size)
        moved = False
        members = [[] for _ in range(count)]
        for i, c in enumerate(chart):
            members[c].append(i)
        for c in order:
            if size[c] == 0 or size[c] > small * total:
                continue
            border = {}
            for i in members[c]:
                for j, w in near[i]:
                    if chart[j] != c:
                        border[chart[j]] = border.get(chart[j], 0) + w
            best, score = -1, 0
            for d, w in border.items():
                cosine = float(axis[c] @ axis[d]) / max(np.linalg.norm(axis[c]) * np.linalg.norm(axis[d]), 1e-12)
                q = w * (0.35 + max(cosine, 0))
                if cosine > -0.2 and q > score:
                    best, score = d, q
            if best >= 0:
                for i in members[c]:
                    chart[i] = best
                members[best] += members[c]
                size[best] += size[c]
                axis[best] = axis[best] + axis[c]
                size[c] = 0
                moved = True
        if not moved:
            break
    return np.unique(chart, return_inverse=True)[1]


def unwrap(parts, size, margin):
    """parts: list of dicts with v, t, chart, density. Adds uv (triangles, 3, 2) to each, packed on one square."""
    objects = []
    for p in parts:
        ob = to_blender('u', p['v'], p['t'])
        me = ob.data
        me.uv_layers.new(name='uv')
        ce = {}
        for i, tri in enumerate(p['t'].tolist()):
            for a, b in ((0, 1), (1, 2), (2, 0)):
                ce.setdefault((min(tri[a], tri[b]), max(tri[a], tri[b])), []).append(p['chart'][i])
        ev = np.empty(len(me.edges) * 2, np.int32)
        me.edges.foreach_get('vertices', ev)
        seam = np.array([len(set(ce.get((min(a, b), max(a, b)), [0]))) > 1 for a, b in ev.reshape(-1, 2).tolist()])
        me.edges.foreach_set('use_seam', seam)
        objects.append(ob)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.unwrap(method='ANGLE_BASED', fill_holes=True, margin=0.0)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    for p, ob in zip(parts, objects):
        uv = np.empty(len(ob.data.loops) * 2, np.float32)
        ob.data.uv_layers[0].uv.foreach_get('vector', uv)
        uv = uv.reshape(-1, 3, 2)
        # True size, then the density this part asks for.
        e1, e2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
        flat = np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]) * 0.5
        _, area = face_normals(p['v'], p['t'])
        for c in range(p['chart'].max() + 1):
            m = p['chart'] == c
            k = np.sqrt(area[m].sum() / max(flat[m].sum(), 1e-12)) * p['density'][c]
            uv[m] = (uv[m] - uv[m].reshape(-1, 2).mean(0)) * k
        ob.data.uv_layers[0].uv.foreach_set('vector', uv.ravel())
    islands, whole = [], 0
    for p, ob in zip(parts, objects):
        uv = np.empty(len(ob.data.loops) * 2, np.float32)
        ob.data.uv_layers[0].uv.foreach_get('vector', uv)
        p['uv'] = uv.reshape(-1, 3, 2).astype(np.float64)
        whole += span(p['uv']).sum()
        drop(ob)
    for p in parts:
        for c in range(p['chart'].max() + 1):
            islands += [(p, idx) for idx in lengths(p['uv'], np.nonzero(p['chart'] == c)[0], 0.45 * np.sqrt(whole))]
    return pack(islands, size, margin)


def span(q):
    """Areas of triangles on the sheet."""
    e1, e2 = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]
    return np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]) * 0.5


def lengths(uv, idx, most):
    """An island that is much longer than wide or longer than `most`, cut across. One long strip would set the scale of a whole sheet."""
    q = uv[idx]
    side = np.sqrt(span(q).sum())
    pts = q.reshape(-1, 2) - q.reshape(-1, 2).mean(0)
    way = np.linalg.eigh(pts.T @ pts)[1][:, 1]
    along = pts @ way
    if np.ptp(along) < min(4 * side, most):
        return [idx]
    count = int(np.ceil(np.ptp(along) / min(2.2 * side, most)))
    place = (along.reshape(-1, 3).mean(1) - along.min()) / np.ptp(along) * count
    return [idx[place.astype(int) == k] for k in range(count) if (place.astype(int) == k).any()]


def cover(tri, n, scale):
    """Cells of an n-grid touched by triangles, drawn by sampling them densely."""
    m = np.zeros((n, n), bool)
    q = tri * scale
    longest = max(np.abs(q - np.roll(q, 1, 1)).max(), 1)
    k = int(np.ceil(longest * 1.6)) + 1
    # Triangles are split by size, so that small ones need few samples.
    span = np.abs(q - np.roll(q, 1, 1)).max((1, 2))
    for lo, hi in ((0, 2), (2, 6), (6, 16), (16, 48), (48, 1e9)):
        g = q[(span >= lo) & (span < hi)]
        if not len(g):
            continue
        k = int(np.ceil(min(hi, longest) * 1.6)) + 1
        i, j = np.meshgrid(np.arange(k + 1), np.arange(k + 1))
        ok = i + j <= k
        a, b = i[ok] / k, j[ok] / k
        w = np.stack([1 - a - b, a, b], 1)
        for s in range(0, len(g), 400):
            pts = np.einsum('kc,tcd->tkd', w, g[s:s + 400]).reshape(-1, 2).astype(int)
            pts = np.clip(pts, 0, n - 1)
            m[pts[:, 1], pts[:, 0]] = True
    return m


def pack(islands, size, margin, n=512):
    """Places islands on one square by trying every free cell, large ones first. Returns the share of the square in use."""
    shapes = []
    total = 0
    for p, idx in islands:
        uv = p['uv'][idx]
        pts = uv.reshape(-1, 2)
        best = None
        for a in np.radians(np.arange(0, 90, 6)):
            r = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
            q = pts @ r.T
            e = q.max(0) - q.min(0)
            if best is None or e[0] * e[1] < best[0]:
                best = (e[0] * e[1], q)
        q = best[1].reshape(-1, 3, 2)
        q -= q.reshape(-1, 2).min(0)
        e1, e2 = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]
        area = (np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]) * 0.5).sum()
        total += area
        shapes.append((q, area, p, idx))
    order = sorted(range(len(shapes)), key=lambda i: -max(shapes[i][0].reshape(-1, 2).max(0)))
    pad = margin * n / size

    def attempt(scale):
        free = np.fft.rfft2(np.zeros((n, n)))
        used = np.zeros((n, n), np.float32)
        spots = {}
        for i in order:
            q = shapes[i][0]
            choice = None
            for turn in range(4):
                c = q
                w = q.reshape(-1, 2).max(0)
                if turn == 1:
                    c = np.stack([w[1] - q[..., 1], q[..., 0]], -1)
                elif turn == 2:
                    c = w - q
                elif turn == 3:
                    c = np.stack([q[..., 1], w[0] - q[..., 0]], -1)
                e = c.reshape(-1, 2).max(0) * scale + pad
                bw, bh = int(np.ceil(e[0])) + 1, int(np.ceil(e[1])) + 1
                if bw >= n or bh >= n:
                    continue
                m = cover(c + pad / 2 / scale, n, scale)
                # Half the gap belongs to each island.
                m[1:] |= m[:-1].copy(); m[:, 1:] |= m[:, :-1].copy()
                hit = np.fft.irfft2(free * np.conj(np.fft.rfft2(m.astype(np.float32))), (n, n))
                ok = hit[:n - bh, :n - bw] < 0.5
                if not ok.any():
                    continue
                ys, xs = np.nonzero(ok)
                k = np.argmin(ys + bh + (xs + bw) * 0.35)
                score = ys[k] + bh + (xs[k] + bw) * 0.35
                if choice is None or score < choice[0]:
                    choice = (score, c, xs[k], ys[k], m)
            if choice is None:
                return None
            _, c, x, y, m = choice
            used = np.maximum(used, np.roll(m, (y, x), (0, 1)))
            free = np.fft.rfft2(used)
            spots[i] = (c + pad / 2 / scale) * scale / n + np.array([x, y]) / n
        return spots
    scale, best = n * np.sqrt(0.74 / total), None
    while best is None:
        best = attempt(scale)
        if best is None:
            scale *= 0.965
    for i, uv in best.items():
        shapes[i][2]['uv'][shapes[i][3]] = uv
    return total * (scale / n) ** 2


def refine(v, t, long):
    """Halves edges until `long(a, b)` finds none that is too long for its place. v may carry more columns than the place."""
    for _ in range(4):
        e = np.sort(np.stack([t, np.roll(t, -1, 1)], 2).reshape(-1, 2), 1)
        edge, of = np.unique(e, axis=0, return_inverse=True)
        cut = long(v[edge[:, 0], :3], v[edge[:, 1], :3])
        if not cut.any():
            break
        new = np.full(len(edge), -1)
        new[cut] = len(v) + np.arange(cut.sum())
        v = np.concatenate([v, (v[edge[cut, 0]] + v[edge[cut, 1]]) / 2])
        m = new[of.reshape(-1, 3)]
        out = [t[(m < 0).all(1)]]
        for k in range(3):
            # The corner k comes first, and x, y and z are the middles of the edges that follow it.
            a, b, c = (t[:, (k + i) % 3] for i in range(3))
            x, y, z = (m[:, (k + i) % 3] for i in range(3))
            one, two = (x >= 0) & (y < 0) & (z < 0), (x >= 0) & (y >= 0) & (z < 0)
            out += [np.stack(q, 1)[one] for q in ((a, x, c), (x, b, c))] + [np.stack(q, 1)[two] for q in ((x, b, y), (a, x, y), (a, y, c))]
            if k == 0:
                all_ = (m >= 0).all(1)
                out += [np.stack(q, 1)[all_] for q in ((a, x, z), (x, b, y), (z, y, c), (x, y, z))]
        t = np.concatenate(out)
    return v, t


def split(part):
    """One vertex per corner that differs in place or texture position."""
    t, uv = part['t'], part['uv']
    key = np.concatenate([t.reshape(-1, 1).astype(np.int64), np.round(uv.reshape(-1, 2) * 65536).astype(np.int64)], 1)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    src = t.reshape(-1)[first]
    return src, uv.reshape(-1, 2)[first], inv.reshape(-1, 3)


def tangents(v, n, uv, t):
    """MikkTSpace through Blender, one per vertex. Returns (N, 4) with the sign in w."""
    ob = to_blender('t', v, t)
    me = ob.data
    me.uv_layers.new(name='uv').uv.foreach_set('vector', uv[t].astype(np.float32).ravel())
    me.polygons.foreach_set('use_smooth', np.ones(len(t), bool))
    me.normals_split_custom_set_from_vertices(n.tolist())
    me.calc_tangents(uvmap='uv')
    tg, sg = np.empty(len(me.loops) * 3, np.float32), np.empty(len(me.loops), np.float32)
    me.loops.foreach_get('tangent', tg)
    me.loops.foreach_get('bitangent_sign', sg)
    tg = tg.reshape(-1, 3)
    out = np.zeros((len(v), 3))
    np.add.at(out, t.ravel(), tg)
    sign = np.zeros(len(v))
    np.add.at(sign, t.ravel(), sg)
    drop(ob)
    out -= n * (out * n).sum(1)[:, None]
    ln = np.linalg.norm(out, axis=1)
    bad = ln < 1e-6
    out[bad] = np.cross(n[bad], [0.0, 0.0, 1.0]) + 1e-6
    out /= np.linalg.norm(out, axis=1)[:, None]
    return np.concatenate([out, np.where(sign < 0, -1.0, 1.0)[:, None]], 1).astype(np.float32)


def weighted(v, t):
    """Normals that lie flat on large faces, so only the bevels between them turn the light."""
    n, area = face_normals(v, t)
    out = np.zeros_like(v)
    for k in range(3):
        a, b = v[t[:, (k + 1) % 3]] - v[t[:, k]], v[t[:, (k + 2) % 3]] - v[t[:, k]]
        angle = np.arccos(np.clip((a * b).sum(1) / np.maximum(np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1), 1e-12), -1, 1))
        np.add.at(out, t[:, k], n * (area * angle)[:, None])
    return out / np.maximum(np.linalg.norm(out, axis=1), 1e-12)[:, None]


def settle(shape, v, h=0.004):
    """Move vertices onto the surface and read its normals there."""
    p = v.T.astype(np.float32).copy()
    for _ in range(3):
        g, ln = sdf.gradient(shape, p, 0.0008)
        p -= g * np.clip(sdf.evaluate(shape, p) / np.maximum(ln, 0.5), -h, h)
    n, _ = sdf.gradient(shape, p, 0.0016)
    return p.T, n.T
