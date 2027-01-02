# Light, art and sound of a map

A map is playable without any of this. Start here when its shape and rules are good. [Making a map](maps.md) comes first.

## Light

`kit.engine.light.set({ sun: { azimuth: 120, elevation: 35, color: '#ffe2b8', power: 9 } })` sets the sun. Sky, haze and exposure are in the same object, see `Environment` in [rig.ts](../src/render/light/rig.ts).

## Art

Put `.glb` files in `assets/` and read them with `kit.file('hall.glb')`. A material with the name of a surface in [surfaces.json](../assets/surfaces/surfaces.json) gets that surface through `kit.engine.materials.dress(model)`. The build finds the names, packs those textures with your map and stops at a name it does not know. `kit.engine.place(kit.file)` loads a place whose light was baked.

A `lobby.webp` in the folder of the map is its picture in the lobby. [Covers](../tools/stage/README.md#covers) tells how to take one.

## Sound

The echo comes from the walls by itself, see [the place you hear](sound.md#the-place-you-hear). `kit.audio.score()` plays the music of a close end, as in the new map.

A place should have a sound with closed eyes too. Lay no hiss under it. Set single things instead that a player can point at, and leave silence between them:

```ts
const quiet = audio.scene([
  { id: 'drip', at: [{ x: 4, y: 0, z: 9 }, { x: -4, y: 0, z: 2 }], every: [1, 5], reach: 18 },
  { id: 'strain', at: { x: 0, y: 7, z: 0 }, every: [14, 40] },
])
// in dispose()
quiet.stop()
```

The game brings these along, so a map needs no recordings for them: `lap`, `swell`, `gull`, `drip` and `runoff` for water, `strain`, `cable` and `links` for steel, chain and rope under load, `gust`, `grit`, `tick` and `pop` for wind, sand and hot metal. `every` is the shortest and the longest pause in seconds. Most pauses are short and a few are long. With several places in reach each time another one sounds. A place that is inside a wall or a moving part, or under water, stays silent until it is free again, so set each beside the thing and above the highest water. A `pitch` below 1 makes the thing larger. In a fight they give way by themselves. When in doubt, set fewer and quieter.

Machines that run get a loop with a rhythm that tells their state. A loop without a beat, such as water, wind or a slide, gets `"loose": true` in the index. The game then goes on at another place before a round is over, so nobody hears it come back. Own sounds go into one `.ogg` with an index in `sound/bank.json`, which holds `{}` while there are none. The folder `sound` arrives last, while the place is being built, so nothing else belongs in it and `view()` never waits for it. [The sound of Heliostat](../maps/heliostat/sound/index.ts) is a good example.
