# Arena architecture

```
src/sim/        The rules of physics and combat. Pure TypeScript, no DOM, no three.js, no clock, no randomness outside sim/random.ts.
src/map/        The contract between the core and a map package, plus the level builder used at build time.
src/net/        Authority, prediction, interpolation and the binary protocol.
src/bots/       Navigation and opponents. Runs in the authority only.
src/client/     Frame loop, input, camera, first-person view. drone.ts and watch.ts are the camera and the picture of whoever only watches.
src/render/     three.js WebGPURenderer, materials, light, effects.
src/audio/      Mixer, positional sound, acoustics.
src/hud/        The in-game screen. watch.ts is the one of whoever only watches.
src/core.ts     Browser entry of the core package.
src/authority.ts  Node entry. Contains the core and the rules of every reviewed map. Never served.
maps/<id>/      One package per map. Layout, rules, view, art and sound. Only src/maps.ts imports from here, and tools/maps.mjs writes that file.
assets/         Finished core assets that ship. Made by tools/, committed with their recipe.
tools/          Asset recipes for Blender and sound, the build, capture and drills.
tests/          Behaviour tests on the simulation, the protocol and the packages.
```

## Rules that keep this working

- **One simulation, two places.** The authority and the browser run the same `src/sim` code. The browser only predicts its own runner. It never decides hits, damage, items or score.
- **Whoever watches is nobody.** A viewer's `slot` is one past the last runner and their `team` is -1. `self` is a dead runner without a slot that goes where the camera is, and `runners` holds everybody in the order of the slots. A map gets `viewer` in its `kit`, and then says nothing about an own side and asks for nothing.
- **Bit-equal results.** Simulation code uses `+ - * /`, `Math.sqrt`, `Math.floor`, `Math.abs`, `Math.min`, `Math.max` and `Math.round` only. Use `sin` and `cos` from `sim/math.ts`. Engines disagree on the built-in ones. State is rounded to the network precision after every step, so a snapshot loses nothing.
- **Axes.** Metres. Y is up. Yaw 0 looks along -Z and grows to the left (counter-clockwise seen from above). Pitch grows upward.
- **A map is data plus small extensions.** `src/map/contract.ts` defines both. A map package receives core helpers through the `kit` argument and imports only types from `src/`, so the core is never packed twice.
- **Packages.** `dist/core.js` with `dist/core/**`, and for each map `dist/maps/<id>.js` with `dist/maps/<id>/**`. The build reports each package's size. Every player needs the core, so keep map-specific assets with their map. `dist/gamelobby.json` tells the lobby which SDK the scripts were built with.
- **Files arrive through the lobby.** The game frame has no network. Read files with `session.asset('core' | 'map', path)`.
- **Erasable TypeScript.** Tests run with Node's type stripping. No enums, no parameter properties. Relative imports carry `.ts`.

## Formats

| Asset | Format |
|---|---|
| Meshes | GLB with meshopt compression, metres, Y up, facing -Z |
| Textures | KTX2 (UASTC for normals, ETC1S or UASTC for the rest). Channels: base colour sRGB, normal (OpenGL, +Y), and ORM = occlusion, roughness, metalness |
| Light maps | Baked in Cycles, second UV set, HDR |
| Sound | Opus in WebM or Ogg, 48 kHz, mono for positional sounds |

Every asset is made here by a script in `tools/` or `maps/<id>/art/`. The script is its provenance.
