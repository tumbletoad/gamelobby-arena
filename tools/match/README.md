# Match

One page that behaves like the lobby: sandboxed seats, the authority in a worker and a network with delay, jitter and loss between them. It builds from source in memory.

```sh
node tools/match/server.mjs sluice 8130      # prints an address with ?play. Open it in a browser and click to play
node tools/match/run.mjs <script.mjs> --map sluice --query "seats=2&bots=4&delay=30&jitter=8&loss=0.01"
```

| Query | Meaning |
|---|---|
| `seats` | Players on this page, side by side |
| `viewers` | People who only watch, beside the players. `match.viewers` has them, and `match.watch(false)` ends their stream |
| `bots` | The number of all runners. Bots fill up what the seats leave free |
| `skill` | As in the lobby |
| `delay`, `jitter`, `loss` | One way, in ms, and a chance from 0 to 1 |
| `set=quality:high,fov:110` | Preferences |
| `mode` | `deathmatch` or `team-deathmatch`. Without it the map plays its own rules |
| `rules=minutes:10` | Settings of the map or the mode |
| `pilots=hard` | A bot of this skill plays every seat, through the same events. Its hand arrives late, so it plays worse than a bot: take no numbers from it |
| `body=bot` | With `pilots`: the bot moves the body itself, as in a real match, and the page follows with its view. The way for films |
| `auto=false` | Wait for `(await match).start()` |
| `play` | For a person. A click captures the mouse, and the page starts again when the match is replaced. Without it a script has the mouse, and your own does nothing |

`--built` plays the packages in `dist/` instead of the source, which is the check before a release. `MATCH_DIST=<folder>` names another folder with packages. `MATCH_SOURCE=<folder>` compiles another copy of the source, `MATCH_ASSETS=<folder>` tries unfinished core assets.

A script plays through the same browser events a person causes: `seat(0).key('KeyW', true)`, `seat(0).tap('Space')`, `seat(0).turn(90, 0, 200)` in degrees to the left and up. `shot(name)` and `film(name, seconds)` keep pictures. This is for development. Final checks run in the real lobby with a host and a guest.
