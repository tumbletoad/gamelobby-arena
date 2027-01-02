# Starter

**Ram a wheel to raise the column, and stand on it when it reaches the top.**

A free for all for up to 6 runners in a hall of 44 x 36 m, with galleries at 4.5 m.

## A round

- A Ram on either wheel calls the column. It waits 3 s, rises 9 m in 3 s, stays 2 s and sinks again.
- Everybody who is on it at the top gets one ride. The first with 5 rides wins.
- The wheels answer again when the column is down.

## Files

| File | What it holds |
|---|---|
| `map.json` | Name, goal in one line, players, teams and settings, for the lobby |
| `plan.ts` | Places and sizes that several files share |
| `layout.ts` | The shape |
| `sim.ts` | The rules and the machine |
| `index.ts` | What only this map shows: signs, a line below the score, words |
| `sim.test.ts` | What must stay true |
| `sound/bank.json` | The index of the map's own sounds. It has none yet, so it holds `{}` |
| `assets/` | Finished models and light, once it has art |
| `generated/` | Written by `tools/map.mjs`: the shape, the ways of the bots and the echo of every space. Commit it, never edit it |
