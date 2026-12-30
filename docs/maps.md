# Making a map

A map package is a place, a machine and a complete ruleset. [design.md](design.md) describes the first two. [architecture.md](architecture.md) says where files go.

```
maps/<id>/layout.ts        The shape, in code, with LevelBuilder. The single source for collision, bots and art.
maps/<id>/generated/       level.json and nav data, written by tools, committed.
maps/<id>/sim.ts           exports `sim: MapSim`. Rules and machine. Pure, shared by authority and prediction.
maps/<id>/view.ts          What only this map draws and plays.
maps/<id>/index.ts         Browser entry of the package. Calls `arena({ sim, view })`.
maps/<id>/art/             Blender recipes. Read the level, build the finished place around it.
maps/<id>/assets/          Finished files that ship.
maps/<id>/sound/           Sounds of the machine and the air.
maps/<id>/README.md        One page: the idea in a sentence, areas and callouts, routes, tricks, measured balance.
```

The script of a map makes one call: `arena({ sim, view })`. Leave `view` out and the core draws the plain solids, the water and the moving parts, so a new map can be played on the first day. `view` gets three.js, the engine, the sound and an empty layer of the screen from the core. A map imports only types from the core, and the build refuses anything else apart from the pure helpers in `src/sim/math.ts` and `src/sim/tuning.ts`.

The core writes the score at the top of the screen. Name the points that win and the number in `state` with the last step in `rules.score`, for example `{ goal: 5, ends: 'ends' }`. `view.goal` is one sentence for the countdown, `view.prompt` says what the Ram would do to a target, and `kit.panel` below the score belongs to the map.

Try it with `node tools/match/server.mjs <id> 8130`. Bots need `node tools/play/nav.ts --map <id>` after every change of the shape.

## What a runner can do

| Move | Reach |
|---|---|
| Walk up | 0.46 m |
| Jump | 1.16 m up, 5.5 m across at run speed |
| Jump with ledge help | 1.7 m up |
| Slide jump, good strafe jump | 7 m across, 8 m and more for experts |
| Jump and wall kick | about 2.2 m up in total, a corner turn at speed |
| Ram jump | about 5 m up, needs the Ram |
| Slug jump | about 8 m up, costs shield |
| Tether | 17 m to any surface |
| Low profile | 1.0 m high, standing 1.8 m, width 0.8 m |

Run 8.1 m/s, experts travel at 11 to 14.

## Rules for the shape

- Crossing the map takes 8 to 10 s at a run. A practised route saves 25 to 35%.
- Most fights happen at 6 to 20 m. Sightlines break at 30 m, with one or two of 45 to 60 m that can be seen from a second side.
- Passages are 4.5 to 6 m wide and at least 4 m high. Doors at least 3 x 3 m.
- No dead ends. Every strong place has three ways in, one of which asks for skill.
- At most three floor heights in one view.
- Big simple volumes. A place is recognised by its silhouette, its light and its sound. Give each a short name people would shout.
- Handrails, pipes, beams and lamp brackets that look usable are usable. Trick routes are designed, found by accident and remembered.
- Collision is smooth. Stairs carry an invisible ramp, trims do not snag, nothing sticks out by a few centimetres.
- Items sit where two routes cross and never where standing still is safe. The strongest tool lies in the open.
- Every spawn faces an open way out, is hidden from the other spawns of the enemy, and has two exits.
- A wheel or lever that a Ram works can be seen from where a runner stands to work it. Walls stop a Ram.
- Somebody new knows within ten seconds what the machine is and what it wants from them.
- Performance: large closed walls that hide what is behind them.
