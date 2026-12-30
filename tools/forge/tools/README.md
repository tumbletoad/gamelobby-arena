# Tools and pickups

Scripts make everything in `assets/tools`. Nothing is downloaded or painted by hand. Shapes, materials and movement are original.

| File | What it does |
| --- | --- |
| `kit.py` | Shapes: castings from distance fields, lathes, prisms and sweeps. Every part has a dense and a light mesh. |
| `paint.py` | Materials for Cycles: graphite, blackened steel, works paint, rubber, brass, glass. Wear, heat, oil and stripes follow attributes of the shape. |
| `family.py` | The rule of the family and the parts that all tools share: handle, trigger, back plate with sunk gauge, front grip. |
| `riveter.py` `breaker.py` `arc.py` `piledriver.py` `plumbline.py` | One design each. `HOLD` is its place before the eye. |
| `pickups.py` | The charge, health, breast plate, charge pack and floor marker. |
| `look.py` | Pictures of the dense models in Cycles. |
| `make.py` | Unwraps, bakes and exports one model with its movable nodes. |
| `clips.mjs` | Movement of the working parts, as functions of time. |
| `assemble.mjs` | Compresses textures, adds clips and world models, writes `grips.json`. |
| `show.mjs` `show.ts` | Pictures of the real first-person module in the real engine. |

## Making them again

Each Blender job takes three to five minutes on a fast graphics card and waits for its turn.

```sh
node tools/forge/blender.mjs --minutes 12 tools/forge/tools/make.py riveter .audit/tools/out
node tools/heavy.mjs --light 8 -- node tools/forge/tools/assemble.mjs .audit/tools/out assets/tools riveter
node tools/forge/tools/show.mjs shots.json .audit/tools/engine
```

`make.py riveter <folder> 1` leaves out the bake and gives a plain grey model in half a minute, to try a shape in the game. `show.mjs --scene place` and `--scene yard` draw the tools in a baked place, whose folder comes from `STAGE_ASSETS`.

After a change in `clips.mjs` or in a hold only the second step is needed, as long as the shape stays the same.

## The hold

`HOLD` and `src/client/firstperson/tuning.ts` decide what a player sees of the tool and the arms. `tests/firstperson/hold.test.ts` draws them with a small rasteriser and measures the picture in every state of movement: how far they reach, what the arm hides, and that nothing comes near the crosshair. `tests/firstperson/models.test.ts` checks the files themselves.

## Axes and names

Design files use millimetres with X right, Y ahead and Z up. The GLB uses metres with X right, Y up and -Z ahead. The origin of a tool is the palm of the right hand.

A tool file holds the node `hands` with the first-person model, and `lod1` and `lod2` with 6000 and 1500 triangles for the hands of others. Nodes that move: `trigger` and `dial` on every tool, and `hammer`, `wheel`, `hot`, `sled`, `jaw_u`, `jaw_l`, `spring_l`, `spring_r`, `puck`, `prongs`, `plasma`, `beam`, `weight`, `tray`, `slug`, `wire`, `drum`, `ratchet`, `sight`, `bob`, `bubble` where they fit. Empty nodes named `at_...` mark places such as the muzzle.
