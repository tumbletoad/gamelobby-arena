# Arena

A fast arena shooter for 1 to 8 friends in [GameLobby](https://github.com/tumbletoad/gamelobby/tree/main), played inside enormous abandoned machines. Everybody starts equal. Bots take the places your friends leave empty.

> **Windows playtest** — One Windows PC logged repeated graphics driver timeouts during Arena matches. We’re investigating the cause. If your display freezes or the driver resets, stop playing on that PC. Please don’t retry to reproduce the problem.

## Maps

A map brings its place, its machine and its own way to win. You can also play every map but the Range as a deathmatch or a team deathmatch, and the machine then rests.

| Map | Default teams | The idea |
|---|---|---|
| [Sluice](maps/sluice) | Two teams | A tidal lock with a pump hall between two chambers. Ram the pumps open for your side and flood the other one to score. The rising water changes the routes. |
| [Heliostat](maps/heliostat) | No teams | A solar furnace in the high desert. Stand alone in the moving shaft of sunlight to score, or bring down whoever does. |
| [Counterweight](maps/counterweight) | Two teams | Two decks hang from one great wheel in a dry dock. Everybody alive weighs their team's deck down, so a team that loses people rises. Be the last team standing before the sea comes in. |
| [Range](maps/range) | No teams | A proving yard to try every tool, jump and slide in. The targets are runners who never fight back. Ram the yellow wheel to make them walk or stand. |

## Controls

Every key can be changed in the lobby under Preferences, also during a round. Mouse sensitivity and zoom sensitivity mean the same as in Counter-Strike, so you can copy your numbers. Show frame rate also shows what your mouse sends and how far the view turned for it.

| Default | Action |
|---|---|
| Mouse | Look |
| W A S D | Run |
| Space | Jump, once for each press. Jumps in a row get lower, and a moment of rest brings the height back. In the air beside a wall it kicks you off. |
| Left Shift | Slide. Hold it while running, best down stairs and slopes. In a jump it draws up your feet, so you get onto higher edges. In water it dives. |
| Left button | Fire |
| Right button | Second fire of the tool |
| E | The Ram. Shoves whatever is in front of it: the floor, a wall, a person, a projectile, a valve. |
| G | Throw a charge |
| Wheel, 1 to 5, Q | Change tools |
| Tab | Scores |
| Esc | Release the mouse |

### Watching

Whoever joins GameLobby as a viewer takes no place in the round and cannot change anything in it. They see everybody, also through walls, so the host decides who may watch. The keys are those of a runner.

| Default | Action |
|---|---|
| Mouse, W A S D | Fly where you look |
| Space, Left Shift | Up and down |
| Wheel | Faster and slower |
| Left button, Right button | Go along with a runner, then the next or the one before |
| 1 to 8 | Go along with that runner |
| Space, along with a runner | Through their eyes or from behind |
| W A S D, along with a runner | Fly on from there |
| H | Hide everything but the picture, and show it again |
| Tab | Scores |

## Build and play

Install Node.js 22.19 or later and npm. Check out the main branch of both projects in sibling folders.

```sh
git clone https://github.com/tumbletoad/gamelobby.git
git clone https://github.com/tumbletoad/gamelobby-arena.git
cd gamelobby
npm run setup
npm start
```

Open the printed GameLobby address. Setup installs dependencies, tests both projects and builds the lobby with Arena. For ZIP downloads or the desktop app, see [GameLobby's build guide](https://github.com/tumbletoad/gamelobby/tree/main#build-from-source).

For changes to Arena, run `npm test` and `npm run build` in `gamelobby-arena`. Stop the lobby and run `npm run build` in `gamelobby` to pick up the new game.

To try Sluice straight from source after setup, stop the lobby and run these commands from `gamelobby`.

```sh
cd ../gamelobby-arena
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

The models, textures and maps are original work made with the recipes in this repository. The sounds are our own mixes, laid together from [recordings in the public domain](licenses/sound.txt) and synthetic parts. Arena and the GameLobby SDK use the [MIT license](LICENSE).

The core includes [three.js](https://threejs.org/) and [notices for its graphics libraries](licenses/graphics.txt). Arena adapts the JavaScript wrapper for the Basis Universal texture decoder so it can run with the lobby's content policy. The WebAssembly decoder is unchanged.
