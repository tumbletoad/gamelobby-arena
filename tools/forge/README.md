# Forge

Makes Arena's surfaces, architectural parts, baked models and baked light with headless Blender 5.2 and Node. Every shipped file has its recipe here or in `maps/<id>/art/`.

```sh
node tools/forge/blender.mjs tools/forge/example.py .audit/forge/example   # dense model to finished GLB in one page
node tools/forge/pack.mjs report assets                                    # size of every file
```

`blender.mjs [--minutes 20] [--light] [--processor] <script.py> [args]` runs a script with `tools/forge` on the import path, in its turn of `tools/heavy.mjs`. `--light` takes one of four light places, for short jobs and pictures that need less than 2 GB. `--processor` is for jobs that never use the graphics card: they do not wait for browsers, and Cycles does not see the card. Two heavy jobs run at a time. A script reads its arguments after `--` in `sys.argv`. Never start `blender.mjs` or `heavy.mjs` from inside a script that already has its turn. It would wait for itself.

## Conventions

| | |
|---|---|
| Units | Metres. In Blender Z is up and a part faces **+Y**. In the game Y is up and it faces **-Z**. The exporter converts. |
| Normal maps | OpenGL, green points up. |
| ORM | Red occlusion, green roughness, blue metalness. Linear. |
| Base colour | sRGB. No light or shadow painted in. |
| Files | `<name>_base.ktx2`, `<name>_normal.ktx2`, `<name>_orm.ktx2` |

## Python: bake a dense model onto a light one

```python
from lib import scene, bake, export

scene.reset()                       # empty scene, Cycles on the GPU
# ... build high (dense) and low (light) ...
bake.unwrap(low)                    # automatic UVs, or make your own seams
bake.prepare_low(low)               # smooth shading, hard edges only at UV borders
bake.high_to_low([(high, low), (high_b_parts, low_b)], '.audit/x/body', size=2048, cage=0.02, curvature=True)
low.data.materials.clear()
low.data.materials.append(bake.material('body', '.audit/x/body'))
export.glb([low], 'assets/x/body.glb', tangents=True)
```

`bake.high_to_low(pairs, out, size=2048, cage=0.02, ray=0, samples=32, ao_samples=256, ao_distance=0.4, margin=16, curvature=False, together=False, maps=('base', 'normal', 'orm'))`

- Writes `<out>_base.png`, `<out>_normal.png` (16 bit), `<out>_orm.png` and, when asked, `<out>_curvature.png` (0.5 is flat, edges brighter, cavities darker). Returns the paths.
- Colour, roughness and metalness come from the one Principled BSDF of each high material. Anything may be connected to its inputs.
- Each high may be a list of objects. All lows of one call share one UV sheet. Pairs do not see each other, so parts can stay in place. `together=True` lets them shade each other.
- `cage` is how far outside the low surface the rays start, in metres. Raise it when dense detail is cut off, lower it when neighbouring detail bleeds in.

`export.glb(objects, path, textures='embed', tangents=False, animations=False, colors=True, max_size=0)`

- `textures='embed'` puts KTX2 images in the file. `'none'` keeps only material names.
- Use `tangents=True` for anything with a baked normal map. Skins, morph targets and actions are exported with `animations=True`.
- Positions and texture coordinates stay on a fine grid of floats, so node transforms are the ones you set.

`scene.sky('sluice' | 'heliostat' | 'studio')`, `scene.camera(position, target, fov)` and `scene.render(path, size, samples)` make test pictures. `image.read`, `image.write`, `image.to_srgb` and `image.dilate` work on numpy arrays with row 0 on top.

## Node: pack.mjs

```sh
node tools/forge/pack.mjs set <prefix> <out prefix> [--size N]                  # all maps of one material
node tools/forge/pack.mjs texture in.png out.ktx2 --kind color|normal|orm|mask  # one image
node tools/forge/pack.mjs texture light.exr light.ktx2                          # HDR
node tools/forge/pack.mjs jobs jobs.json                                        # many, see setJobs
node tools/forge/pack.mjs thin maps/<map>/assets <out folder>                   # a packed light without the room that no face shows
node tools/forge/pack.mjs glb in.glb out.glb --textures embed|none
```

The same functions can be imported: `texture`, `textures`, `setJobs`, `cube`, `assemble`, `thin`, `glb`, `report`.

Images become UASTC with rate-distortion optimisation and Zstandard, which three's `KTX2Loader` turns into BC7 or BC6H on desktop. Mipmaps are made here. Normals are averaged as vectors, and the detail they lose raises the roughness of the smaller levels, so distant metal does not sparkle. `--lambda` trades size for error. The default is 1.5 for colour and ORM and 0.75 for normals.

`--etc1s --quality 255` makes images three to five times smaller. The library uses it for nearly all colour, never for normals. It holds only five bits per channel, so a faint noise per block keeps soft pale colours from turning into yellow and blue clouds. `glb --textures none` also turns texture coordinates from metres into repeats of the shared surface, and `--instance` stores repeated meshes once with a list of places. A copy of a surface under a name of its own keeps the property `surface` from `lib/surface.py`, which says how many metres one repeat covers. A material built in another way has to set it, or its picture comes out at one metre. `tests/forge/copies.test.ts` measures this in the models of all maps.

## Surfaces

`surfaces/surfaces.json` lists them, `surfaces/<recipe>.py` makes them in numpy, `surfaces/build.mjs` runs both steps and writes `assets/surfaces/`.

```sh
node tools/forge/surfaces/build.mjs                     # everything
node tools/forge/surfaces/build.mjs timber --png        # only the images of one recipe or surface, in .audit/forge/surfaces
node tools/forge/surfaces/build.mjs timber --pack       # only the KTX2 files
node tools/forge/blender.mjs tools/forge/surfaces/look.py .audit/forge/look --views 4 timber   # 1 m, 4 m, along the wall, 60 m
```

| Field | Meaning |
|---|---|
| `tile` | Metres of one repeat. `size` gives width and height where they differ. |
| `shares` | Maps taken from another surface with the same relief. |
| `macro` | Strength of the slow world-space variation that hides the repeat. |
| `alpha`, `decal` | The colour map has alpha. A decal lies on another surface. A recipe's own copy, named after its surface like `decal_marks_ember`, is baked as that surface. |
| `look` | What the engine should add as `SurfaceLook`: `wear` and `dirt` for the marks in the vertex colours, `detail` for close views, `tint` for paint. |
| `plain` | One colour without images. It travels in the model and is not in the shipped list. |
| `pack` | Options of pack.mjs per map. |

A recipe works on a `Field` from `lib/field.py`. It knows its size in metres, and everything it makes wraps at the edges: `noise`, `cells`, `run` (what flows down), `stamp`, `scatter`, `grid`, then `normal` and `occlusion` from one height in metres. Describe what happened to the material in that order: poured or cast, assembled, painted, touched, rained on. `even` and `flat` remove slow changes that would show as a pattern from far away. The `macro` surface brings such changes back at sizes that never line up.

Sheets for decals:

- `decal_rust`: four by two runs of 0.5 x 1 m. `decal_leak`: four stains side by side, 0.5 x 2 m. The source is at the top of each.
- `decal_algae`: 3 x 1.5 m, repeats sideways. The water stood 0.92 m above the lower edge.
- `decal_marks`: four by four signs of 0.5 m, in white. `decal_marks_ochre` and `decal_marks_dark` are the same sheet in other paint. Row 1 hazard stripe (repeats sideways), chevron, double chevron, arrow. Row 2 bar, upright bar, ring, dot. Row 3 triangle, waves, sun, cross. Row 4 corner, hatched field, bars, dashes.

## Kit

About 110 parts on a grid of 0.5 and 1 m, in `kit/<family>.py`. `assets/kit/<family>.glb` holds them as separate nodes with their lighter versions `<name>_lod1` and `_lod2`. `assets/kit/kit.json` gives file, triangles, materials and bounds.

```sh
node tools/forge/blender.mjs --light tools/forge/kit/build.py                          # GLB files and kit.json
node tools/forge/blender.mjs tools/forge/kit/build.py --look .audit/forge/look pipes   # pictures
```

Map recipes place them in Blender:

```python
from lib import kit
kit.place('column_iron_4m', (6, 2, 0))
kit.place('railing_4m', (0, 5, 4), 90)      # turned counter-clockwise seen from above
```

Parts for walls have their back at y = 0 and face +Y. Floors, girders and rails have their top at z = 0 or start there. Each family file says so per part. Material names are surface names. Vertex colours hold marks for the engine: red on edges that lose their paint, green for dirt in corners, blue for water, alpha for the light that reaches a corner. `surface.mark(ob, see)` adds marks by place, such as splash at the foot of a wall. `Part.cut` gives it an edge to end at. Build new parts with `lib/mesh.py`: plates, sections, tubes, turned pieces, bolts and rivets with chamfers, texture coordinates and lighter versions.

## Light

```python
from lib import light
light.spot((0, 4, 1.8), (-5, 0, 0), (10, 10, 9))      # a reflection spot and the room it stands for
light.bake('maps/sluice/assets', 'environment.json')  # preview=True for a quick look
```

`node tools/forge/blender.mjs --minutes 45 tools/forge/light/bake.py <scene.blend|scene.glb> <folder> <environment> [--preview]` does the same for a finished file. The environment is the engine's `Environment` as JSON, or a preset from `light/presets.json`. The sky is computed with the same formulas as in the engine.

The bake writes `world.glb` with light maps on the second UV set, `props.glb` with instances that take their light from probes, `light_<n>.ktx2`, `light.probes` and `light.json`. `lib/light.py` describes them. `loadBaked` in `yard/stage.ts` shows how to load them.

- Light maps hold irradiance / pi of sky, bounces and lamps. Direct sunlight is left out, because the engine draws its own sun with shadows. `sun_mask=True` adds the share of the sun as an extra picture.
- Large flat things get a light map. Dense and small ones become instances. The property `light` on an object overrules this: `map`, `probe`, or `shade` for something that only blocks light.
- Glass blocks in a floor let light through and sight not. The property `passes` on their material says how much of the light behind them shows on their face, for red, green and blue. The bake adds it, the sun with it. To the game they stay a closed surface, so nobody reads a shadow in them.
- `texels` on an object sets its own density. Leave out faces that nobody can see. They cost room.
- `glare` on an object is for the case of a lamp whose tubes only glow. A few centimetres from the lamp iron gets a hundred times the usual light and looks as white as the tubes. With `ob['glare'] = 0.3` that share stays of all light beyond 0.35, and the rest of the map does not change.
- Walls must be closed volumes. Probes and texels that see the back of a face count as buried and take their light from outside. A side that nobody can see may still be missing, because the shadows in the game are cast by both sides of a face, as in the bake.
- A skin of rows, like rock before a wall, begins and ends in sight. Its narrow faces share one patch of the light map when they look in similar directions. If one of them lies inside the wall, the whole patch can come out black, with any number of rays.
- A final bake ends with an error when places in sight lose their light on the way into the map. Its files are written, but must not ship. Places that nobody can see only get a line in its output. "Nobody" means from every walkable place, crouched, in a jump and up to 10 m above it. Gates and other moving parts hide nothing there, a wall hides nothing from behind when the game draws only its front, and a slit under two centimetres shows nothing. A surface of the library is drawn from its front only, grating excepted. A plain material is drawn from both sides, because Blender marks it so, and then its back counts as well. Without `map_id` every such place is an error.
- Without the card, `blender.mjs --processor --minutes 100` bakes the same recipe on 12 threads. Heliostat takes 26 minutes there instead of 6 and needs up to 4.5 GB. Bake with `--final 16` into a scratch folder first: in five minutes it goes through every step and shows black places. Its brightness is noise.

`light.bake(..., map_id='heliostat', clefts=('rock_cut',))` ends with a repair, `mend.ts`. A black place that a runner sees in the open takes the light of the nearest lit surface that looks the same way, 60 cm away at most. If there is none, like at the flat side of a ring, it takes the light of the nearest lit surface within 30 cm that is not turned away. Of two faces in one plane the darker one takes the light of the brighter one, because nobody knows which of them the picture shows. `clefts` names the materials that are dark on purpose, and those stay as they are. The step says how many texels it changed and where, and warns where a face becomes more than twice as bright as what lies around it. Above 2 % of all texels it changes nothing and the bake ends with an error, because then the fault is in the recipe. `node tools/forge/mend.ts <map> <folder of a bake>` says the same about a finished folder, and writes nothing without `--out`.

**What no face shows costs nothing.** The page of a light holds room between its patches and beside the slanted ones. `unread.ts` says which blocks of 4 x 4 texels are needed: those that a face comes nearer to than two texels, half a texel for the filter of the card and 1.5 to spare. Every other block becomes a copy of the one before it, and that packs to almost nothing. A needed block keeps every bit, for nothing is encoded again. So the light stays as it was at the places that the faces cover, and 1.5 texels around. This is no promise about everything that a card can ever read: it snaps corners to parts of a pixel, and one pixel of a face seen from the side can hold many texels.

The step belongs to the packing, so every bake and every repair goes through it. **The check that counts is the comparison at the bake.** It decodes the light from before and after the step and writes nothing when they differ at a face or 1.5 texels around it. The test in the repository only shows that nothing is left to thin. It has no light from before, so it cannot see whether too much is gone. When the first three lights were checked by a separate program, one trial spoiled blocks that a single face alone needs: that is a sample of spoiled blocks and does not prove that a forgotten face would be found. The step counts on how the game reads a light: one level, no anisotropy, no repeating and no multisampling. Whoever changes that has to change `unread.ts` first. `node tools/forge/pack.mjs thin maps/<map>/assets <folder>` does the same for a light that is packed already.

`mend.ts` looks at the whole rectangle around a slanted face. So on a light that went through the step it may count other repairs than on the raw light, and a normal bake gives it the raw one.

`node tools/forge/dark.ts <map> [folder of a bake]` searches the finished light for black places that a runner can see from a walkable place. It takes up to a minute and needs neither Blender nor a browser. Slits and narrow feet are dark by themselves and do not count. The eye finds a line first, however thin, so the tool also joins dark places to lines and lists them by their length, from half a centimetre wide and a metre long. Those that it calls "all dark" have no light near them to take.

`node tools/forge/cover.ts <map> [folder of a bake]` compares the picture with the collision by rays, in about ten seconds and without Blender or a browser. It names every solid that one sees through although it stops shots, shots that stop in the air, things that look solid but let shots pass, and places in a drop where a falling body gets into the drawn rock. It also names two surfaces that lie in one plane. Both claim the same pixels there, so one of them has to stand out or lie lower by at least a millimetre. Floors of `grating` are the usual case: they stop shots, so a floor in a fight needs closed plates. Surfaces show their front side only, so a floor of thin plates also needs an underside. Glass that the game draws itself stands in `cover.json`, because no model holds it.

`cover.json` says for every map which moving parts belong to which mover, and which faults it already has. The tool ends with an error only when something is new or clearly worse. After a repair, or when a new number is meant, `--known` writes the present ones down.

## Yard

`yard/yard.py` builds a court of 20 x 20 m from the kit alone, bakes it and writes pictures. It is the test of the whole path.

```sh
node tools/forge/blender.mjs --minutes 30 tools/forge/yard/yard.py .audit/forge/stage/yard --look
STAGE_ASSETS=.audit/forge/stage node tools/capture.mjs --scene yard --camera court --out court.png
```
