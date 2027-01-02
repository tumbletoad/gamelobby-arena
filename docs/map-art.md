# Light, art and sound of a map

A map is playable without any of this. Start here when its shape and rules are good. [Making a map](maps.md) comes first.

## Light

`kit.engine.light.set({ sun: { azimuth: 120, elevation: 35, color: '#ffe2b8', power: 9 } })` sets the sun. Sky, haze and exposure are in the same object, see `Environment` in [rig.ts](../src/render/light/rig.ts).

## Art

Put `.glb` files in `assets/` and read them with `kit.file('hall.glb')`. A material with the name of a surface in [surfaces.json](../assets/surfaces/surfaces.json) gets that surface through `kit.engine.materials.dress(model)`. The build finds the names, packs those textures with your map and stops at a name it does not know. `kit.engine.place(kit.file)` loads a place whose light was baked.

A `lobby.webp` in the folder of the map is its picture in the lobby. [Covers](../tools/stage/README.md#covers) tells how to take one.

## Sound

The echo comes from the walls by itself, see [the place you hear](sound.md#the-place-you-hear). `kit.audio.score()` plays the music of a close end, as in the new map. Own sounds go into one `.ogg` with an index in `sound/bank.json`, which holds `{}` while there are none. The folder `sound` arrives last, while the place is being built, so nothing else belongs in it and `view()` never waits for it. [The sound of Heliostat](../maps/heliostat/sound/index.ts) is a good example.
