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
| `hooks` | One example each of glass, a decal, a mark, a late glow, a refraction, clear water, a light map, runners and a tool in the hands |
| `place` | A baked place, loaded with `engine.place` as a map does it. `STAGE_ASSETS` names the folder above `place/`, with `world.glb`, `props.glb`, `light.json` and what that names. `stage.json` beside them may hold an `environment` and `cameras` as `{ eye, at, fov }`. |

A scene is a function that fills an engine and returns named cameras. Add it to `scenes.ts`.

## Covers

The pictures that the lobby shows are moments of the game, taken in its own engine: the real map with its rules, water and machine, runners who follow orders in the real simulation, and the effects of what they do. There is no HUD and no own hands. After a new bake one command takes them all again and writes `art/arena.webp` and `maps/<id>/lobby.webp`. A map gets 1600x900 and less than 300 kB. The picture of the game fills a page on a wide screen, so its `size` is 2560x1440 and it may take 500 kB:

```sh
node tools/stage/covers.mjs                 # all
node tools/stage/covers.mjs sluice          # one
```

It also writes `.audit/covers/sheet.jpg`, which shows every cover in the cuts of the lobby on a light and a dark card: 600x238, 283x320, 339x208, 144x88 and 64x44. Look at it before a commit. The maps have to be told apart in the smallest one.

The recipes stand in `covers.json`, and `Cover` in `covers.ts` names every field. A recipe has a map, the state of its rules, a camera, runners with orders and the moment of the picture in seconds. To look for a better one, put variants into a file of your own. `moment` may be a list there and gives a picture for each. Tries are small and take a few seconds:

```sh
node tools/stage/covers.mjs --try tries.json .audit/covers/tries
node tools/stage/covers.mjs --sheet .audit/covers/tries.jpg .audit/covers/tries/*.jpg
```

- With `own` a recipe looks through the eyes of a runner, with hands, tool and muzzle flash. That is no cover, but it shows any tool at any place of a real map.
- `light` changes sun, sky, haze or picture for one cover. The baked light holds sky and bounced light only and does not follow the sun, so look at the shaded sides when you turn it.
- `lead` lets the machine of a map run before anybody stands on it. On Counterweight it has to be 0, because a round without anybody ends at once.
- Show only what the rules can give. On Counterweight `begun`, `crew`, `from`, `to` and `left` put the decks into the middle of a move. `ember` and `tide` have to be the numbers of runners who live in the picture, or the rules begin another move.
- On Heliostat the light is gold only while one runner stands in it. With two or more it is contested and turns cool, so whoever closes in has to stay outside its radius.
- A leap needs the jump in it. Whoever starts in the air can press `jump` in the first 0.07 s. The leap is widest 0.13 s later, with one knee up and the other leg behind. It reads from the side only. From the front the same pose looks like hanging.
- Whoever starts inside a wall dies before the picture. Runners with their life at the end stand in the output of a try.
- The lobby fills boxes between 283x320 and 300x119, centres the picture and cuts off what does not fit. The middle half of the width and the middle 70% of the height are always there, so whole heads belong inside them.
- Every map has a main colour and one large shape. At 64x44 the colour does most of the work. The game is dark green and red, Sluice teal and sand, Heliostat late gold with teal, Counterweight pale concrete with iron red. The game has a runner in front of the dark gear window, so no cover of a map shows a whole ring. The wheel of Counterweight is cut by the edge and stands in the open sky.
- Covers stand next to each other in the lobby, so their arrangements differ too. In the game's cover one runner stands large in front. On Sluice two leap at each other, on Heliostat two close in on one who holds the light, on Counterweight one leaps in from the left and one runs and fires up from the right.
- An edge that is nearly white or nearly black fades into the card of one of the themes.
- A new map needs one entry in `covers.json`, with `out` set to `maps/<id>/lobby.webp`.

## Pictures of the guide

Each tool in the guide has a small picture, drawn from the model of the game on a transparent background. After a change of a model one command draws them again and writes `art/guide-<name>.webp`, 512x512:

```sh
node tools/stage/guide.mjs                  # all
node tools/stage/guide.mjs --out .audit/guide ram
```

The angles stand in `portraits`. The lobby shows the pictures 72 to 96 pixels wide on light and dark pages, so look at them in that size.

## Times

The game itself never asks the card how long something takes, on no way of drawing. `clock.ts` hangs itself on an engine from outside for our measurements.

`measured.gpu` runs from the first pass of a frame to the last, with the gaps between them. `measured.parts` times every pass alone, so their sum is what the card really worked. On WebGL 2 the parts are the better number, because the browser puts other work in the gaps.

A card that waits for the next picture lowers its clock. Times taken at 60 pictures a second came out about twice too high on Sluice, and `low` looked as slow as `high`.
So keep it busy: `node tools/stage/fight.mjs --crowd --quiet --map <id>` is the measure for every map, and a page of your own asks for the next picture through a `MessageChannel`, never `requestAnimationFrame`.

## Start

```sh
node tools/stage/start.mjs                      # both backends, one player, twice the same map
node tools/stage/start.mjs --webgl --players 2  # two pages at the same time on one card
node tools/stage/start.mjs --webgl --covered    # behind the loading picture, as in the lobby
```

Measures a launch from the page of the lobby to the first complete picture, with every step the game names in `src/render/trace.ts`. The first launch has no known shaders: every shader gets a number that is new in each run, so neither the browser nor the driver has seen it. `--known` leaves that out. Quality `auto` writes the level it chose into the table. In the game, the setting for the frame rate prints the same steps to the console.

Three rules keep a start short. Nothing waits for a picture tick, because Chrome gives a game behind the loading picture of the lobby only one per second (`src/render/awake.ts`). A look of a surface is numbers and pictures, never another shader, so all surfaces of a map share a few programs. Solid things on WebGL 2 are drawn into one target of whole numbers (`src/render/frame/packed.ts`), because Direct3D 11 builds a shader for three targets twice.

## A fight

```sh
node tools/stage/fight.mjs --crowd --quiet        # every pass on every quality level, eight runners in front of the camera
node tools/stage/fight.mjs --crowd --quiet --size 1920x1080,2560x1440,3840x1600   # several sizes in one match
node tools/stage/fight.mjs --watch 45 --players 2 # what quality `auto` picks, and how even the pictures come
node tools/stage/fight.mjs --worst 60 --quiet --levels ultra   # the slowest single pictures of a minute, and what was new in them
```

Bots play a real match and one of them holds the camera. `--quiet` takes the whole machine, so use it for numbers that decide something and leave it out for a look.

`--worst` also names what the browser built beside a late picture. Chrome draws the HTML of the game with shaders of its own and builds each kind when it shows for the first time, and every picture waits for that. Blurs, masks and round or conic gradients cost most, up to 200 ms together. So a kind of look in the HUD that is not there from the start should show once, too faint to see, before the round begins.

### What is not proven on weak graphics

The level `low` was made for the graphics inside a processor and measured on one, the AMD Radeon Graphics of a Ryzen 7950X: 9.5 ms at 1080p and scale 0.55 on WebGPU. These tests ended on 30 December 2026, after four times in one day the driver stopped answering (Windows report LiveKernelEvent 141). Each time a script had asked the driver for the time of every pass, which the game does not do. The cause is not known, so `low` is not qualified on such chips. The return after a lost device was tried by ending the graphics process of Chrome, never successfully after a real loss.

Do not choose that chip with browser flags again. Everything about lost devices is tested with a stand-in.

## Light of a map

A place from `tools/forge/lib/light.py` brings its own `light.probes`, and `engine.place` loads it. A map without a bake calls `engine.light.gather(area, bounces, file)`. That collects the light at every start and takes seconds, until this has written the file:

```sh
node tools/stage/probes.mjs heliostat             # writes maps/heliostat/assets/light.probes
```

Run it again when walls, colours or the sun change.

## Sizes

```sh
node tools/stage/sizes.mjs 60
```

Changes the size of the picture, the quality and the resolution scale many times while the game draws, on WebGPU and WebGL 2, once in the scene `hooks` and once in the middle of a fight. Sizes are small, large, odd or zero, go back to an earlier one, and come several within one frame. It fails on every console error or warning, on a picture that does not show the same as before, and on any texture, buffer or framebuffer that was not given back. Run it after a change to `src/render/frame/` and after an update of three.js. `--webgpu` or `--webgl` runs one half.

## Smoothing

`src/render/frame/temporal.ts` collects each picture over many frames, and keeps lines thinner than a pixel where nothing moved. What moves has to say so, or its edges stay behind as scratches. Everything made with `engine.materials` does that by itself, at any speed, with its shadow. A material that writes its own `urgency` above 0.03 keeps no lines either, as the water does.

Look for scratches with the picture enlarged, right after something moved, over a plain floor of about its own brightness. On a busy floor they hide.

## Contact shadows

The light of a place is baked, so in the shade nothing dark lies under what moves. `src/render/frame/contacts.ts` adds it. Runners have it already (`src/render/footing.ts`). A solid thing gets it with one call, which returns a function that ends it:

```ts
engine.contacts.follow(object)
```

It helps up to about half a metre above a floor. What floats higher, or stands above its own dark plate as the pickups do, gains nothing. Only the light from all sides gets darker, so it never adds to the shadow of the sun. Things that never move have theirs in the bake.

## Which GPU

Check the `gpu` field. Headless Chrome with `channel: 'chrome'` uses the real graphics card for both paths without special flags. Pictures and matches run in the browser as players have it. Only `--measure` and the timing of `fight.mjs` add the two flags of `tools/stage/precise.mjs`, for the name of the card on WebGPU and times finer than 0.1 ms, and their output says so. A name with SwiftShader or Basic Render means that the picture came from a software renderer.

One picture is no benchmark. The card runs at a low clock during a single frame, so its time is several times too high. `--measure` keeps it busy.
