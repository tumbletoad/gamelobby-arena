# Arena

A fast arena shooter for 1 to 8 friends in [GameLobby](https://github.com/tumbletoad/gamelobby), played inside enormous abandoned machines. Everybody starts equal. Bots take the places your friends leave empty.

> The second edition is being built on this branch. Movement, combat, prediction, bots and all three maps are playable in plain blocks. The finished look of the maps, runners and tools is on its way.

## Maps

A map is a complete way to play. It brings its place, its machine and its own way to win.

| Map | Players | The idea |
|---|---|---|
| [Sluice](maps/sluice) | Two teams | A tidal lock with a pump hall between two chambers. Ram the pumps open for your side and flood the other one to score. The rising water changes the routes. |
| [Heliostat](maps/heliostat) | Free for all | A solar furnace in the high desert. Stand alone in the moving shaft of sunlight to score, or bring down whoever does. |
| [Counterweight](maps/counterweight) | Two teams | A hoist in a deep shaft. The living weigh their deck down, so a crew that loses runners rises, and the last crew standing takes the round. |

## Controls

Every key can be changed in the lobby under Preferences, also during a round.

| Default | Action |
|---|---|
| Mouse | Look |
| W A S D | Run |
| Space | Jump. Hold it to jump again on landing. Press it beside a wall to kick off. |
| Left Shift | Slide. Hold it while running. In water it dives. |
| Left button | Fire |
| Right button | The second function of the tool |
| E | The Ram. Shoves whatever is in front of it: the floor, a wall, a person, a projectile, a valve. |
| G | Throw a charge |
| Wheel, 1 to 5, Q | Change tools |
| Tab | Scores |
| Esc | Release the mouse |

## Build and play

Use Node.js 22.19 or later. Check out `gamelobby` and `gamelobby-arena` next to each other. In `gamelobby-arena`:

```sh
npm ci
npm test
npm run build
```

Then build and start GameLobby as its README describes. It takes Arena from `dist/`.

To play a map straight from source, without the lobby:

```sh
node tools/match/server.mjs sluice
```

Open the printed address, click the picture and play against bots. See [tools/match](tools/match/README.md) for more players, network delay and scripted input.

## How it is made

- [VISION.md](VISION.md) says how it should feel.
- [docs/design.md](docs/design.md) holds the rules, the tools and the look.
- [docs/architecture.md](docs/architecture.md) explains the code.
- [docs/maps.md](docs/maps.md) is the guide for making a map.
- [docs/research.md](docs/research.md) lists what we learned from other games, with sources.

The computer that hosts the lobby decides hits, items and score. Every player's browser predicts only its own movement. The host can influence a round, so play with people you trust.

## Credits

Every model, texture, sound and map is original and made by the recipes in this repository. The build bundles [three.js](https://threejs.org/), its KTX2 and meshopt decoders, and the GameLobby SDK. See [LICENSE](LICENSE).
