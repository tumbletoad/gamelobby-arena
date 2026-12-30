"""Render setups that every tool shares: a daylight set, cameras, stand-in hands. For judging, not for shipping."""
import math
import os
import bpy
import numpy as np
from mathutils import Matrix, Vector
import kit

FOV = 55.0  # vertical field of view of the first-person layer, the same number as in src/client/firstperson/tuning.ts


def plain(name, colour, rough=.6, metal=0.0, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*colour, 1)
        b.inputs['Emission Strength'].default_value = emit
    return m


def link(name, mesh, mat=None, parent=None, matrix=None):
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    if mat:
        mesh.materials.clear()
        mesh.materials.append(mat)
    if parent:
        ob.parent = parent
    if matrix is not None:
        ob.matrix_local = matrix
    return ob


def smooth(mesh, angle=35):
    mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), bool))
    mesh.set_sharp_from_angle(angle=math.radians(angle))


def show(tool, material, scale=.001):
    """Links the high meshes of a tool below one empty. material: function(mat name) -> material."""
    root = bpy.data.objects.new(tool.name, None)
    bpy.context.scene.collection.objects.link(root)
    root.scale = (scale,) * 3
    for p in tool.parts.values():
        smooth(p.hi)
        ob = link(p.name, p.hi, material(p.mat), root)
        ob['node'] = p.node
    return root


def hall():
    """A plain concrete place with openings, so metal has something honest to reflect."""
    con = plain('concrete', (.36, .355, .34), .85)
    nt = con.node_tree
    n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = 3
    n.inputs['Detail'].default_value = 8
    r = nt.nodes.new('ShaderNodeValToRGB')
    r.color_ramp.elements[0].color = (.31, .305, .295, 1)
    r.color_ramp.elements[1].color = (.41, .405, .39, 1)
    r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = .35, .65
    g = nt.nodes.new('ShaderNodeTexCoord')
    nt.links.new(g.outputs['Object'], n.inputs['Vector'])
    nt.links.new(n.outputs['Fac'], r.inputs[0])
    nt.links.new(r.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color'])
    dark = plain('dark', (.07, .075, .08), .6)

    def slab(c, s, m=con):
        link('slab', kit.prism_mesh('slab', [(c[0] - s[0] / 2, c[1] - s[1] / 2), (c[0] + s[0] / 2, c[1] - s[1] / 2), (c[0] + s[0] / 2, c[1] + s[1] / 2), (c[0] - s[0] / 2, c[1] + s[1] / 2)], c[2] - s[2] / 2, c[2] + s[2] / 2, .03, 2, None, 'z'), m)
    slab((0, 8, -1.72), (30, 40, .2))
    slab((-7, 10, 1.5), (1, 14, 7))
    slab((8, 14, 2.5), (1, 18, 9))
    slab((0, 24, 1.5), (30, 1, 9))
    for i in range(5):
        slab((-4.2, 6 + i * 4, 1.4), (.7, .7, 6.4))
        slab((5.2, 7 + i * 4, 1.4), (.7, .7, 6.4))
    slab((0, 15, 4.8), (9, 26, .5))
    slab((2.2, 11, -1.1), (2.4, 1.4, 1.2), dark)
    slab((-2.0, 15, -1.0), (1.8, 1.8, 1.4))


def camera(at, look, fov=FOV, ortho=None, vertical=True):
    c = bpy.data.cameras.new('cam')
    c.clip_start = .01
    c.sensor_fit = 'VERTICAL' if vertical else 'HORIZONTAL'
    if ortho:
        c.type = 'ORTHO'
        c.ortho_scale = ortho
    else:
        c.angle = math.radians(fov)
    o = bpy.data.objects.new('cam', c)
    bpy.context.scene.collection.objects.link(o)
    o.location = at
    d = Vector(look) - Vector(at)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = o
    return o


def hand(side='r', fist=20.0):
    """A stand-in glove around a grip whose axis is Z at the origin. Knuckles forward."""
    s = 1 if side == 'r' else -1
    f = []
    R = fist + 9
    for i in range(4):
        z = 24 - i * 21
        rr = 10.5 - i * .7
        pts = [(s * (R + 6), -16, z), (s * (R + 2), 14, z), (s * 6, R + 8, z), (-s * (R - 3), 16, z), (-s * (R - 6), -6, z)]
        f.append(kit.join(*[kit.capsule(a, b, rr) for a, b in zip(pts, pts[1:])], k=3))
    palm = kit.join(kit.box((s * (R + 5), -14, -6), (26, 44, 92), 11), kit.box((s * 8, -R - 8, -6), (56, 24, 88), 11), k=10)
    thumb = kit.join(kit.capsule((s * 10, -R - 4, 26), (-s * (R - 4), -12, 38), 13), kit.capsule((-s * (R - 4), -12, 38), (-s * (R - 6), 22, 36), 11), k=6)
    wrist = kit.capsule((s * 14, -R - 10, -20), (s * 34, -R - 90, -50), 31, 36)
    return kit.join(palm, thumb, wrist, *f, k=4)
