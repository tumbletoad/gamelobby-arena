# Making a map

A map is a place with a machine in it and a complete way to win. It is one folder in `maps/`. You need Node 22.19 or later, some TypeScript and a browser.

## Start

```sh
node tools/map.mjs new boiler-room     # a small map that works, in maps/boiler-room
node tools/map.mjs play boiler-room    # prints an address. Open it and click to take control
node tools/map.mjs check boiler-room   # says in plain words what is wrong
```

An id has small letters, digits and hyphens. While `play` runs, change any file of the map and the page starts again. A new shape takes some seconds more, because the bots learn their ways by trying them.

The new map has a column that rises when somebody rams a wheel. Whoever is on it at the top gets a point. Change it step by step into your own map, or empty the files and keep their frame.

| File | What it holds |
|---|---|
| `map.json` | Name, goal in one line, players, teams (0 or 2) and settings, for the lobby. `work` names the column of the results that counts what a runner did for the machine. [Sluice](../maps/sluice/map.json) has a choice among its settings |
| `plan.ts` | Places and sizes that several files share |
| `layout.ts` | The shape |
| `sim.ts` | The rules and the machine |
| `index.ts` | What only this map shows and plays |
| `sim.test.ts` | What must stay true |
| `sound/` | Its own sounds. `bank.json` holds `{}` while there are none |
| `assets/` | Finished models and light, once it has art |
| `generated/` | Written by the tools. Commit it, never edit it |

The tools also write the map into `game.json`, `src/maps.ts` and the table of the [README](../README.md). Commit those too. A `lobby.webp` in the folder is its picture in the lobby.

## The shape

`layout.ts` builds the solids that stop runners, shots and eyes. Units are metres. X is east, Y is up, north is -Z. Yaw 0 looks north, 90 west, 180 south and 270 east. These lines show the calls, and their places are only examples.

```ts
b.box([-4, 0, -2], [4, 3, 2], { name: 'wall/north', surface: 'tile' })   // two corners
b.ramp([0, 0, 8], [0, 4.5, 0], 4, 0.4)                                    // middle of both ends on the surface, width, thickness
b.prism([[0, 0], [4, 0], [2, 3]], 0, 6)                                   // an outline of [x, z], bottom, top
b.cylinder(6, 0, 1, 0, 9)                                                 // x, z, radius, bottom, top
b.mover('column', () => b.box([-2, -1, -2], [2, 0, 2]))                   // a part that the machine moves
b.water('basin', [-9, -3, -9], [9, 6, 9])                                 // a box that can hold water
b.item('health', [5, 0, 3])
b.spawn([20, 0, 15], 90)                                                  // a start. A team map adds 0 or 1
b.mark('wheel/0', [10.8, 1.3, 0])                                         // a named place, read as level.marks
```

Every solid is convex. Surfaces are `concrete`, `tile`, `iron`, `grate`, `stone`, `sand`, `wood`, `glass` and `rubber`. They decide the sound and the marks of shots. Items are `piledriver`, `plumbline`, `breaker`, `arc`, `charges`, `plate`, `health` and `health-large`.

| Move | Reach |
|---|---|
| Walk up | 0.46 m |
| Jump | 1.16 m up, 5.5 m across at run speed |
| Jump with ledge help | 1.7 m up |
| Slide jump, good strafe jump | 7 m across, 8 m and more for experts |
| Jump and wall kick | about 2.2 m up in total |
| Ram jump | about 5 m up, needs the Ram |
| Slug jump | about 8 m up, costs shield |
| Tether | 17 m to any surface |

A runner is 0.8 m wide, 1.8 m tall and 1.0 m when low. Run speed is 8.1 m/s. Experts travel at 11 to 14.

What makes a shape good:

- Crossing it takes 8 to 10 s at a run. Most fights happen at 6 to 20 m. Sightlines break at 30 m, with one or two longer ones that can be seen from a second side.
- Passages are 4.5 to 6 m wide and at least 4 m high. Doors are at least 3 x 3 m.
- No dead ends. A strong place has three ways in, one of which asks for skill.
- Big simple volumes. Each place has a name of one word that people would shout.
- Stairs are ramps in the collision. Nothing sticks out by a few centimetres. What looks usable is usable.
- Large closed walls hide what is behind them, which also keeps the picture fast.
- Items lie where two routes cross. The strongest tool lies in the open.
- Give one and a half to two times as many starts as runners. Each looks 12 m or more along a way out, with something to recognise in view. The core never deals two enemies a start in each other's view, if there are enough hidden ones.
- Everybody can see the machine from most of the map, and knows within ten seconds what it wants from them.

## The rules

`sim.ts` exports `sim`. Its `rules()` returns an object that the host and every browser build for themselves. [contract.ts](../src/map/contract.ts) describes every part.

| Part | What it does |
|---|---|
| `state`, `fields` | The numbers that everybody knows, and how finely each is sent. 1 means whole numbers |
| `points`, `teamPoints`, `score` | The score, and what the core writes at the top of the screen |
| `targets` | Places that a Ram can work, such as a wheel. Walls stop a Ram |
| `machine(tick, out)` | Sets the height, place and turn of every moving part, and the water |
| `affect(runner, command, tick)` | Pushes a runner, for a vent or a belt |
| `rammed`, `died`, `step` | Change the score and the state. Only the host calls them |
| `outcome(world)` | `null` while the round goes on, then the winner |
| `goals(world, runner)` | Where bots want to be |
| `announcements` | The names that `world.announce()` may send, for words and sounds |

Three rules keep the game the same on every computer:

- `machine` and `affect` read only `state`, `tick` and the runner. Store when something began, and work out where it is now. The browsers then move it without a word from the host.
- Use `sin` and `cos` from `src/sim/math.ts`. Browsers disagree on the built-in ones. Take chance only from the `random` that `rules()` receives.
- A step is 1/120 s. `TICK` is one second of them.

A lift carries whoever stands on it. A part that presses a runner into a wall or the floor ends that life. Show such a place clearly, or leave 2 m of room.

## Bots

Bots try every walk, fall and jump of the map with the real movement and remember what works. They need two things from you.

- `goals()` returns places with a value. Bots compare the goals with each other, so a goal of 16 matters twice as much as one of 8. How they weigh the best goal against items and fights is the same on every map. The act is `hold` to stand there, `ram` to work a target and `reach` to come near.
- `scenes` lists up to eight states of the machine, such as a lift below, half way and at the top. Bots learn their ways in each one. The navigation stores them by number, so keep their order. On a team map, every state needs its mirror image in the list, or one side gets the better bots.

`node tools/play/match.ts --map <id> --bots 6 --rounds 20` plays whole rounds in seconds. It prints how long they last, who wins, how fights go, where bots get stuck and which items nobody takes.

## What only this map shows

`index.ts` calls `arena({ sim, view })`. `view(kit)` gets three.js, the engine, the sound and an empty `kit.panel` below the score. `kit.plain()` draws the bare shape, so you can play from the first minute. [view.ts](../src/map/view.ts) describes every part.

- `goal` is one sentence for the countdown. `{ram}` becomes the key of the Ram.
- `prompt` says what a Ram would do to a target right now, or `null`.
- `signs` mark up to six places through walls.
- `update(frame)` runs for every picture and `event(e, frame)` for everything that happens.

**Light.** `kit.engine.light.set({ sun: { azimuth: 120, elevation: 35, color: '#ffe2b8', power: 9 } })` sets the sun. Sky, haze and exposure are in the same object, see `Environment` in [rig.ts](../src/render/light/rig.ts).

**Art.** Put `.glb` files in `assets/` and read them with `kit.file('hall.glb')`. A material with the name of a surface in [surfaces.json](../assets/surfaces/surfaces.json) gets that surface through `kit.engine.materials.dress(model)`. The build finds the names, packs those textures with your map and stops at a name it does not know. `kit.engine.place(kit.file)` loads a place whose light was baked.

**Sound.** `kit.audio.room('hall')` or `'open'` sets the echo, and `kit.audio.score()` plays the music of a close end, as in the new map. Own sounds go into one `.ogg` with an index in `sound/bank.json`. [The sound of Heliostat](../maps/heliostat/sound/index.ts) is a good example.

## Limits

- A map imports only types from `src/`, apart from `src/sim/math.ts` and `src/sim/tuning.ts`. The build stops at anything else.
- The package stays below 100 MB. The build prints what is heavy.
- 1 to 8 runners. A free for all, or the two teams Ember and Tide.
- Only include work that is your own or licensed, and say where it comes from.

## Before you share it

1. `node tools/map.mjs check <id>` says that nothing is wrong. Read its hints too.
2. Open the address of `play` with `/?seats=2&bots=2` for a host and a guest side by side. `delay=60&loss=0.01` adds a bad line, see [the match tool](../tools/match/README.md). Then play a round with a friend in GameLobby.
3. Write one page in the map's `README.md`: the idea, the places, the routes, and what you measured.
