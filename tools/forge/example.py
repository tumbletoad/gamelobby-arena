"""The whole path in one page: dense model, light model, bake, material, GLB, picture.
node tools/forge/blender.mjs tools/forge/example.py <output folder>"""
import os
import sys
import bmesh
import bpy
from lib import bake, export, scene

out = sys.argv[sys.argv.index('--') + 1]
scene.reset()


def box(name, size, bevel=0.0, segments=1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segments, profile=0.7, affect='EDGES')
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    me.shade_smooth()
    return scene.link(bpy.data.objects.new(name, me))


# 1. The dense model has real materials: one Principled BSDF each, with any nodes behind its inputs.
paint = bpy.data.materials.new('paint')
p = paint.node_tree.nodes['Principled BSDF']
p.inputs['Base Color'].default_value = (0.09, 0.14, 0.12, 1)
p.inputs['Roughness'].default_value = 0.45
brass = bpy.data.materials.new('brass')
p = brass.node_tree.nodes['Principled BSDF']
p.inputs['Base Color'].default_value = (0.78, 0.57, 0.28, 1)
p.inputs['Metallic'].default_value = 1
p.inputs['Roughness'].default_value = 0.3
body = box('high', (0.5, 0.3, 0.3), 0.02, 4)
body.data.materials.append(paint)
high = [body]
for x in (-0.18, 0.18):
    for z in (-0.09, 0.09):
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.025, depth=0.03, location=(x, 0.155, z), rotation=(1.5708, 0, 0))
        bolt = bpy.context.object
        bolt.data.materials.append(brass)
        high.append(bolt)

# 2. The light model has UVs and hard edges only at UV borders.
low = box('box', (0.5, 0.3, 0.3), 0.012)
bake.unwrap(low, margin=0.02)
bake.prepare_low(low)

# 3. Bake, build the material, export.
print(bake.high_to_low((high, low), os.path.join(out, 'box'), size=1024, cage=0.03, curvature=True))
low.data.materials.clear()
low.data.materials.append(bake.material('box', os.path.join(out, 'box')))
export.glb([low], os.path.join(out, 'box.glb'), tangents=True)

# 4. Look at it.
for h in high:
    h.hide_render = True
scene.sky('studio')
scene.camera((0.7, 1.0, 0.5), (0, 0, 0), 40)
scene.render(os.path.join(out, 'box.png'), (1280, 720), 64)
