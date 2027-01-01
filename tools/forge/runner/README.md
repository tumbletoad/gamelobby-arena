# The runner

Scripts make everything in `assets/wedge`: the one body that every player wears, its movement and the arms of the first person. Nothing is downloaded or painted by hand. Shapes, materials and movement are original.

`assets/runner` holds the suit before this one, with the same movement. `RUNNER` in `src/render/runner/model.ts` names the one that is worn: model, textures, first-person arms and glass change together. `tools/build.mjs` names the one that stays out of the package, so change it there as well. Its own shapes and paint stand in `first/`. With `RUNNER=runner` in the environment, `build.py` and `pack.mjs` make it again. The helpers for pictures always show `wedge`.

| File | What it does |
| --- | --- |
| `skeleton.py` | Bones, rest pose and proportions |
| `sdf.py` | Shapes as distance fields: plates, bevels, grooves, seals |
| `design.py` `armour.py` | The suit, gloves and boots, and every plate over them |
| `rig.py` | Skin weights, computed from the anatomy |
| `motion.py` `gaits.py` `actions.py` `holds.py` `clips.py` | Movement as functions of time. Feet are planted by a solver. Each hold has one frame per pitch. |
| `lowpoly.py` | From a shape to the light mesh: decimation, hidden faces, charts |
| `maps.py` | Paint, wear, dust and the fine normals, read straight from the shapes |
| `first/` | Shapes and paint of the suit in `assets/runner` |
| `build.py` | The stages in order. `glb.py` writes the files. |
| `pack.mjs` | Levels of detail, compact clips, KTX2 textures. Installs the finished set in one move. |
| `showing.mjs` | Finds the triangles that anybody can see, over moments of play and of death |
| `stage.ts` | Scenes for `tools/capture.mjs`: `runner`, `runnerYard`, `runnerFilm` |
| `look.py` `view.py` `strip.py` `shape.py` `clearance.py` | Pictures of shapes and movement, and a search for plates that cut into each other |

## Making it again

```sh
node tools/forge/blender.mjs --minutes 20 --processor tools/forge/runner/build.py low ao maps mesh
node tools/heavy.mjs --light 10 -- node tools/forge/runner/pack.mjs
```

| Changed | Stages |
| --- | --- |
| A shape or the size of a part | `low ao maps mesh`, then `pack.mjs` |
| Paint only | `maps`, then `pack.mjs` |
| Clips or skin weights | `mesh`, then `pack.mjs --models` |

The stages can also run one by one, with the same result. All of them work on the processor. `GROOVES` in `build.py` puts the narrow grooves, stitches and fasteners of the shapes into the paint. The suits in `assets` are made without them.

`low` stops when anything stands in front of the sight. `>> HOLE` names a place where the light mesh lacks a face that one can see.

## What has to stay true

- Both hands stay on the tool, the muzzle stays on the aim and no tool goes through the Ram, with all five tools and in every change of way. `tests/runner/hands.test.ts` prints the worst value and when it happens. The steps are in `rig.ts`: the left elbow swings in, and the tool comes closer when an arm is too short.
- The outer face of the housing around the glass is turned metal, so the sight stands off the dark face in shade. It has no light of its own.
- `tests/runner` plays every clip, falls and moments of play on the files that ship, at every level of detail: nothing tears, no plate floats, no hip plate goes into the thigh plate, nothing comes through the face, feet stand still, the helmet stays where shots look for it.
- The volumes that shots hit stand in `src/sim/shapes.ts`. The body follows them and not the other way round.
- Four steps of brightness keep a runner readable in shade: suit, trunk, forearms with the tool, paint. `maps.py` sets them, and the soft light in `src/render/material/runner.ts` keeps them apart where a place is dark.
- Loose dust has a channel of its own, the blue of the mask. The game lays it on the coat, and `coats` in `src/render/material/runner.ts` holds how strongly each colour takes it, next to its pigment. Grime stays in the base colour.
- Paint wears on edges that touch something. No wear in grooves, no rows of bolts, no pale trims.
- The soft shadow between the plates is measured over the moments of play in `MOMENTS` of `build.py`, because a bent joint lays open what the rest pose hides. No texel at a seam stays unbaked, or it shows as a pale crack.
- Every plate shades as one curve. `facet` and `hull` round the turns of a cross-section by `curve`, and only a bevel or the end of a plate is a hard edge.
- `low` reads the shapes on a grid finer than the rims of the plates. On a coarse one the rims come out in teeth.
- There are four levels of detail. `SWITCH` in `src/render/runner/model.ts` says where each takes over: 3.5, 7.3 and 21 m in the view of the game. What a level leaves out is smaller than a point of the picture there.
- All levels keep the outline, stay closed and show as much of the sight as the first one. `pack.mjs` holds the points around the glass.
- Every level but the first loses the faces that nobody can see (`FINE` in `pack.mjs`). Left in, they come through the plates over them as black patches. `tests/runner/levels.test.ts` looks for holes and such patches in moments that the search did not use. When it fails after a change of a clip or a movement, run `pack.mjs` again.
- A runner in the first level throws the shadow of the second. `tests/runner/cost.test.ts` prints what a runner costs by distance.
- The normal maps hold how far a face leans to the right in the colour and how far up in the opacity. Three channels weigh nearly three times as much and look the same.

```sh
node tools/capture.mjs --scene runner --camera head --camera stand --out runner.png
node tools/capture.mjs --scene runnerFilm --camera film --turntable 19 --out film.mp4
```
