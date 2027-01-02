# Making a map

A map is a place with a machine in it and a way to win that is only there. Every map to fight on can also be played as a deathmatch and a team deathmatch, and you get both for nothing. A map to [practise on](#a-map-to-practise-on) has neither. It is one folder in `maps/`. You need Node 22.19 or later, some TypeScript and a browser. `look` takes its pictures with an installed Google Chrome.

## Start

```sh
node tools/map.mjs new boiler-room     # a small map that works, in maps/boiler-room
node tools/map.mjs play boiler-room    # prints an address. Open it and click to take control
node tools/map.mjs look boiler-room    # draws a plan and four views at eye height, in .audit/look
node tools/map.mjs check boiler-room   # says in plain words what is wrong
```

An id has small letters, digits and hyphens. While `play` runs, change any file of the map and the page starts again. A new shape takes some seconds more, because the bots learn their ways by trying them. Run `check` after every change of the shape. A round does not show when two starts see each other.

The new map has a column that rises when somebody rams a wheel. Whoever is on it at the top gets a point. Change it step by step into your own map, or empty the files and keep their frame.

Its `README.md` says what each file holds. `map.json` is for the lobby: name, goal in one line, the name of its own way to play (`modeName`), players, teams (0 or 2) and settings, for example a choice as in [Sluice](../maps/sluice/map.json). `minutes` is how long an ordinary match takes, shortest and longest. `guide` tells a new player in two short pieces how this map is won, as GameLobby's `docs/integration.md` describes it. `work` names the column of the results that counts what a runner did for the machine. `teamScoreLabel` names what the number of a team counts, in the same words as the panel.

The tools write `generated/`, and the map into `game.json`, `src/maps.ts` and the table of the [README](../README.md). Commit all of it and edit none. To remove a map, delete its folder and run `make` on another one.

## The shape

`layout.ts` builds the solids that stop runners, shots and eyes. Units are metres. X is east, Y is up, north is -Z. Yaw 0 looks north, 90 west, 180 south and 270 east. The places in these lines are only examples.

```ts
b.box([-4, 0, -2], [4, 3, 2], { name: 'wall/north', surface: 'tile' })   // two corners
b.ramp([0, 0, 8], [0, 4.5, 0], 4, 0.4)                                    // middle of both ends on the surface, width, thickness
b.prism([[0, 0], [4, 0], [2, 3]], 0, 6)                                   // an outline of [x, z], bottom, top
b.cylinder(6, 0, 1, 0, 9)                                                 // x, z, radius, bottom, top
b.hull([[0, 0, 0], [4, 0, 0], [0, 0, 4], [0, 3, 0]])                      // the tightest solid around these points
b.mover('column', () => b.box([-2, -1, -2], [2, 0, 2]))                   // a part that the machine moves, built around its own 0, 0, 0
b.water('basin', [-9, -3, -9], [9, 6, 9])                                 // a box that can hold water
b.item('health', [5, 0, 3])
b.spawn([20, 0, 15], 90)                                                  // a start. A team map adds 0 or 1
b.free([-6, 4.5, 10], 0)                                                  // a place to return to when only kills count
b.mark('wheel/0', [10.8, 1.3, 0])                                         // a named place, read as level.marks
b.limits(() => b.box([-40, -9, 30], [40, 20, 34]))                        // holds back only the camera of a viewer, where it could fly out and see the map from behind
```

Every solid is convex. Surfaces are `concrete`, `tile`, `iron`, `grate`, `stone`, `sand`, `wood`, `glass` and `rubber`, for the steps, the echo and the marks of shots. Items are `piledriver`, `plumbline`, `breaker`, `arc`, `charges`, `plate`, `health` and `health-large`.

| Move | Reach |
|---|---|
| Walk up | 0.46 m |
| Jump | 1.9 m up, 7.3 m across at run speed |
| Jump with ledge help | 2.2 m up, 1.5 m right after another jump |
| Jump, low on the way, with ledge help | 2.7 m up, 2 m right after another jump |
| Slide jump | 8.5 m across, 12 m after a way down |
| Jump and wall kick | about 2.8 m up in total |
| Ram jump | about 5 m up, needs the Ram |
| Slug jump | about 8 m up, costs shield |
| Tether | 17 m to any surface |

A jump right after another one has half of the energy. The full height is back 1.5 s after one full jump, and up to 2.5 s after several in a row, so give a stair of high blocks a place to stand on, or steps of up to 1.5 m.

A runner is 0.8 m wide, 1.8 m tall and 1.0 m when low. Run speed is 7.3 m/s. Experts travel at 9 to 13.

What makes a shape good:

- Crossing it takes 8 to 10 s at a run. Most fights happen at 6 to 20 m. Sightlines break at 30 m, with one or two longer ones that can be seen from a second side.
- Passages are 4.5 to 6 m wide and at least 4 m high. Doors are at least 3 x 3 m.
- No dead ends. A strong place has three ways in, one of which asks for skill.
- Big simple volumes and large closed walls. Each place has a name of one word that people would shout.
- Stairs are ramps in the collision. Nothing sticks out by a few centimetres. What looks usable is usable.
- Items lie where two routes cross. The strongest tool lies in the open.
- Give one and a half to two times as many starts as runners. Each looks 12 m or more along a way out, with something to recognise in view. The core never opens with two enemies in each other's view, if there are enough hidden starts. Whoever returns starts out of sight, at best 32 m from the nearest enemy, and in a free for all nearer to the best place of `goals()`. A start that ends in `true`, as in `b.spawn([20, 0, 15], 90, 1, true)`, serves only the opening of a round and the others only returns, so the first picture can show what the map is about.
- Everybody can see the machine from most of the map, and knows within ten seconds what it wants from them.
- Using the machine pays, also for somebody in the middle of a fight. A duel is decided in about 2 s, so what it does comes at once or lasts for the next fights too, and it takes something from the others while it leaves something with the own side. Ask on paper before you build it: if I use it and then stand still for ten seconds, am I better off than they are? The wheel in Sluice passes this, and so does the winch in Counterweight. A turning bridge that needed 2 s did not, and we gave up that map.

## The rules

`sim.ts` exports `sim`. Its `rules()` returns an object that the host and every browser build for themselves. [contract.ts](../src/map/contract.ts) describes every part.

| Part | What it does |
|---|---|
| `state`, `fields` | The numbers that everybody knows, and how finely each is sent. 1 means whole numbers |
| `points`, `teamPoints`, `score` | The score, and what the core writes at the top of the screen |
| `targets` | Places that a Ram can work, such as a wheel. Walls stop a Ram. `machine` may move them, and bots follow |
| `machine(tick, out)` | Sets the height, place and turn of every moving part, and the water |
| `affect(runner, command, tick)` | Pushes a runner, for a vent or a belt, or changes its shield |
| `rammed`, `died`, `step` | Change the score and the state. Only the host calls them |
| `marks(runner)` | Whether touching this runner is worth something now. The core keeps the answer with each hit or push and gives it to `died`, so a map remembers nobody itself |
| `outcome(world)` | `null` while the round goes on, then the winner |
| `goals(world, runner)` | Where bots want to be |
| `announcements` | The names that `world.announce()` may send, for words and sounds |

Four rules keep the game the same on every computer:

- `machine` and `affect` read only `state`, `tick` and the runner. Store when something began, and work out where it is now. The browsers then move it without a word from the host.
- What the machine alone does to a runner, also to health or shield, belongs in `affect`. Only the host runs `step`, so whatever happens there reaches the player late.
- Use `sin` and `cos` from `src/sim/math.ts`. Browsers disagree on the built-in ones. Take chance only from the `random` that `rules()` receives.
- A step is 1/120 s. `TICK` is one second of them.

Under a part that comes down a runner ducks without a key, and stands up as soon as there is room. A part that leaves less than 1 m, or presses a runner into a wall, ends that life. Show such a place clearly, or leave 2 m of room.

## Deathmatch

`src/map/modes.ts` holds the rules of the two ways to play that every map to fight on has: one point for each kill, up to a number of kills or the end of the time. The machine rests, nobody can work it, and the core writes the goal, the score and the news. Three things make it good on your map.

- `b.free()` in `layout.ts` gives the places where runners return, twelve or more, all over the map, each behind cover and with a way out. They belong to no side. Teams still open on the sides of the map. Without them everybody returns at the starts.
- `rest(options)` beside `rules` in `sim.ts` gives the machine at rest: `state`, `fields`, `machine` and `affect`, for a map whose machine would otherwise stand still in a bad place or push somebody. Most maps do without it.
- `kit.still` is true in `view(kit)`. What the map writes, marks or offers is not shown then. A wheel that nobody can turn also gives up its yellow.

`node tools/play/match.ts --map <id>@deathmatch --bots 6` plays it, and so does `<id>@team-deathmatch`.

## A map to practise on

With `"practice": true` in `map.json` and `practice: true` in `sim`, a map has targets instead of bots. [Range](../maps/range) is one.

- Targets take every place behind the players, eight runners in all, whatever the lobby says about bots. `rules()` learns from `players` how many places come first. Only the host gets that number, so nothing that a browser works out may depend on it.
- `steer(target, world)` in the rules gives the command of a target in each step: where it looks, walks and ducks. A target obeys the same movement as everybody. To put one back at its start, call `world.recall(target)`, which leaves behind what stuck in it. It takes nothing that lies on the map, and it can be hit from its first step on.
- The lobby hears only of the players. Targets have no score, no result and no place among the computer players.
- The map has only its own way to play, without the two deathmatches. Without `score` there is no score and no clock, and with an `outcome` that stays `null` nothing ends it.
- `b.item(kind, at, wait)` takes the steps until a thing returns, where the usual wait is too long.

## Bots

Bots try every walk, fall and jump with the real movement and remember what works. They need two things from you.

- `goals()` returns places with a value. Bots compare the goals with each other, so a goal of 16 matters twice as much as one of 8, and one that is 9 s away counts half. The act is `hold` to stand there, `ram` to work a target and `reach` to be there before it counts. When every goal is `reach`, bots get ready first and at most one goes early.
- `scenes` lists up to eight states of the machine, such as a lift below, half way and at the top. Bots learn their ways in each one. On a team map, every state needs its mirror image in the list, or one side gets the better bots.

## What good numbers are

`node tools/play/match.ts --map <id> --bots 6 --rounds 20` plays whole rounds in seconds and ends with a judgement. Play them again with `--skill expert,regular` to see what being better is worth. `--set minutes=4` changes a setting. Rules also get names that `map.json` lacks, which helps to compare variants.

| 4 to 8 bots | Healthy | Sluice and Heliostat |
|---|---|---|
| Match | 3 to 12 minutes | 3.7 to 9.7 |
| Life | 10 to 25 s | 12 to 23 |
| New life to first enemy | 1 to 5 s | 1.4 to 3.2 |
| Time without an enemy | up to 25% | 1 to 8% |
| Stuck | up to 3% | 1.5 to 2.3% |
| Looks at a wall right in front | up to 4% | 1.1 to 3.2% |
| Leads at half time and loses | 15 to 70% | 32 to 67% |
| Rounds that the experts win | 70% or more | 100% |

Its pictures in `.audit/play/<id>` show where runners were, fell and saw each other. `node tools/play/returns.ts --map <id>` tells which starts are unsafe or far from the next fight.

## What only this map shows

`index.ts` calls `arena({ sim, view })`. `view(kit)` gets three.js, the engine, the sound and an empty `kit.panel` below the score. `kit.plain()` draws the bare shape, so you can play from the first minute. [view.ts](../src/map/view.ts) describes every part. Models, light and sound have [their own page](map-art.md).

- `goal` is one sentence for the countdown, and it stands at the top of the score table during a round. `{ram}` becomes the key of the Ram. The game reads it in every picture, so a getter can say something else before the next round, as in [Counterweight](../maps/counterweight/panel.ts). With `kit.viewer` it says what the sides do, and asks for nothing.
- `earns` is one short line in the score table that says what gives points, with its numbers from the rules, as `worth` in [Sluice](../maps/sluice/panel.ts). A map to practise on counts nothing. Its table has the title Practice and the names of the players, and `earns` says what else one can do there.
- `teamScoreLabel` is one or two words for what the number of a team counts, for example "Floods". The score table then shows that number beside its word instead of in the column of the points.
- `prompt` says what a Ram would do to a target right now, or `null`.
- `signs` mark up to six places through walls. The first letter of `text` stands in the sign, or an `icon`. A sign is `full` when somebody has the place. Set `theirs` when that is the other team, and it gets eight sides. Colour alone does not tell everybody whose it is. Give `ground`, the height of the floor at the place, and a sign in view gets a small arrow up or down while that floor is at least 3 m above or below the feet and rises by more than one in five. A sign on a wall ahead otherwise looks as if its place were right there. Leave `ground` out for a sign on somebody and for one that leads to a stair or round a corner itself. Set `above` when its point is the top of somebody's head, and it covers nobody. Whoever is in `frame.runners` may still be behind a corner, so a sign on somebody asks `frame.sees` first.
- `kit.newsLine()` returns `say(message, about)`, for one or two short sentences beside the panel. Ask for it once, after the panel has its content. `about` is the team, or the slot in a free for all. News about the own side stands left, about others right. Leave it out when the news concerns everybody. What `say` returns takes the sentence back, for when it stops being true before its time is up. The panel shows how things stand, the news what just happened. Keep the words in a function without a page, as `lineOf` in [Sluice](../maps/sluice/panel.ts), so a test can read them.
- The panel fades to a third while somebody in sight stands behind it. A line with a number that counts right then gets the class `plate`, directly in the panel. It stands on the dark plate of the screen, and only the plate fades. Parts of it that may fade as well get the class `fades`, as in [Heliostat](../maps/heliostat/panel.ts).
- `update(frame)` runs for every picture and `event(e, frame)` for everything that happens.

Make materials with `kit.engine.materials.lit({ color })`. Lit materials of three.js itself draw black. Yellow is only for what a Ram can work, ember and tide only for the teams.

## Limits

- A map imports only types from `src/`, apart from `src/sim/math.ts` and `src/sim/tuning.ts`. The build stops at anything else.
- Check the size report from the build. Leave out unused assets and share files across maps when that saves a download. Keep the detail a player can see or hear. There is no fixed byte limit.
- 1 to 8 runners. A free for all, or the two teams Ember and Tide. A map for fewer than eight says so twice: in `players` of `map.json` for the lobby, and as `seats` in `sim.ts` for the bots. `check` compares them.
- Only include work that is your own or licensed, and say where it comes from.

## Before you share it

1. `node tools/map.mjs check <id>` says that nothing is wrong. Read its hints too.
2. Run `play` and open its address with `/?play&seats=2&bots=4`. `bots` counts all runners, so this is a host, a guest and two bots. Click the seat you want to steer. `delay=60&loss=0.01` adds a bad line, see [the match tool](../tools/match/README.md). Then play a round with a friend in GameLobby.
3. Write one page in the map's `README.md`: the idea, the places, the routes, and what you measured.
