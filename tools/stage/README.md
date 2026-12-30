# Stage

`tools/capture.mjs` shows a model or a scene exactly as the game renders it. It starts headless Chrome, draws, writes a picture or a clip and stops. No window opens. It waits for its turn through `tools/heavy.mjs` by itself, so do not wrap it.

```sh
node tools/capture.mjs --glb riveter.glb --out riveter.png
node tools/capture.mjs --glb riveter.glb --out sheet.png --sheet
node tools/capture.mjs --glb riveter.glb --out turn.mp4 --turntable 6
node tools/capture.mjs --scene corner --camera room --out room.png --measure 3
```

Put several captures in one turn with `--and`. They share one browser, which is much faster than separate calls.

```sh
node tools/capture.mjs --glb a.glb --out a.png --and --glb a.glb --webgl --out a-webgl.png --and --glb a.glb --light desert --out a-desert.png
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--glb` | Model. Meshopt and KTX2 work. | |
| `--scene` | A scene of `tools/stage/scenes.ts` instead of a model | |
| `--camera` | A camera of that scene. Repeat it for a sheet. The JSON line lists them all. | |
| `--out` | `.png` for a picture, `.mp4` for a clip | |
| `--light` | `coast` overcast, `desert` late sun, `studio` neutral | `coast` |
| `--size` | Size of the whole picture | `1600x900` |
| `--orbit` | Azimuth and elevation in degrees. 0,0 looks at the front, which faces -Z. Repeat it for a sheet of views. | `35,20` |
| `--sheet` | Front, right, back, left and two views from above in one picture | |
| `--distance` | 1 fits the bounding sphere. Smaller is closer. | `1.15` |
| `--target` | Point to look at, `x,y,z` in metres | centre |
| `--fov` | Vertical field of view in degrees | `35` |
| `--turntable` | Seconds for one full turn | |
| `--clip`, `--time` | Name or number of an animation, and the second to show. A clip without `--turntable` plays for six seconds. | |
| `--fps` | Frames per second of a clip | `30` |
| `--webgl` | Use the WebGL 2 path | WebGPU |
| `--quality` | `low`, `medium`, `high` or `ultra` | `ultra` |
| `--measure` | Draws the first view for this many seconds and reports times in milliseconds | |
| `--curve` | `arena`, `agx` or `neutral`, to compare film curves | `arena` |
| `--no-ground` | Leave out the floor | |
| `--url`, `--wait` | Take a picture of a page after this many seconds instead | `3` |

Each capture prints one line of JSON with the GPU that was used, the size in metres, triangles, meshes, materials, the time to compile, and every console error and warning once. The exit code is 1 after an error.

`STAGE_ASSETS=<folder>` looks there first for files of `assets/`, to try things that do not ship yet.

## Scenes

| Scene | Shows |
| --- | --- |
| `corner` | An old pump room at full quality: concrete, tile, iron, brass, glass, a wet floor, sun shafts and a lamp |
| `greybox` | A level of brushes with the measured grid |
| `hooks` | One example each of glass, a decal, a mark, a late glow, a refraction, a light map, runners and a tool in the hands |

A scene is a function that fills an engine and returns named cameras. Add it to `scenes.ts`.

## Times

`measured.gpu` runs from the first pass of a frame to the last, with the gaps between them. `measured.parts` times every pass alone, so their sum is what the card really worked. On WebGL 2 the parts are the better number, because the browser puts other work in the gaps.

## Sizes

```sh
node tools/stage/sizes.mjs 60
```

Changes the size of the picture, the quality and the resolution scale many times while the game draws, on WebGPU and WebGL 2, once in the scene `hooks` and once in the middle of a fight. Sizes are small, large, odd or zero, go back to an earlier one, and come several within one frame. It fails on every console error or warning, on a picture that does not show the same as before, and on any texture, buffer or framebuffer that was not given back. Run it after a change to `src/render/frame/` and after an update of three.js. `--webgpu` or `--webgl` runs one half.

## Which GPU

Check the `gpu` field. Headless Chrome with `channel: 'chrome'` uses the real graphics card for both paths without special flags. `--enable-webgpu-developer-features` is there for the name of the card and for timestamps finer than 0.1 ms. `--enable-unsafe-webgpu` belongs to it. A name with SwiftShader or Basic Render means that the picture came from a software renderer.

One picture is no benchmark. The card runs at a low clock during a single frame, so its time is several times too high. `--measure` keeps it busy.
