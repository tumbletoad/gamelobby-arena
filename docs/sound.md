# Hearing Arena

A runner crosses a grate above you. The studs touch twice. The hollow bars keep ringing after the foot leaves. You can follow the runner by the next footfall even when a wall takes the treble away.

## The works

Everything has weight. A runner is a person in heavy armour: boot, plate and strap, and a floor that answers. Concrete gives a dull, heavy knock with a little grit in it, tile a clean one, iron rings low, a grate buzzes and wood is hollow. The heel lands first, the tip of the sole 50 to 90 ms later. Slow steps are put down instead of dropped. Your own left and right steps differ slightly in pressure and stride, and your plates move with you. You hear those of others within 9 m. A landing grows evenly with the speed of the fall: a plain jump already sets down the armour, a deep fall brings down all of it. A slide grinds on for as long as it lasts, faster and higher with speed. The first plunge lands with a broad slap. Repeated entries displace less spray. Who climbs out drips. Water runs off steel at the culverts.

Sluice has three pumps. Their pilot pipes sound at 734, 842 and 961 Hz. One stroke means idle. Ember adds a quick second stroke. Tide answers with two late strokes. A closing valve rings out across the map. Each surge speeds up the pumps and adds a faster drive beneath them until the flood ends. Three blasts warn of a flood at half, three quarters and nine tenths full. Both teams hear the same pressure front as the chamber fills. The winner's horn opens a second reed. The loser's reed chokes and sags. Water runs back through the countdown.

On the flooded side, two catches let go high above the sea. The Storm Gate runs out its chains faster and faster until the first edge strikes stone. The leaf rebounds once. Spray falls back through the guides. The winches draw it up softly during the countdown. On the final flood the gate stays down.

In Heliostat, the light beats like something alive: a strong glass note at 426 Hz and a weak one, 0.8 s apart, with quiet between them. Its pitch drops as the light descends from the dish. One warm pulse tells everyone that scoring has opened. Later arrivals strike three times at the new station. The note rises under a single holder and drops when contested. A falling holder releases the shutter in one breath. Everyone hears it settle back to the note of the free light. The catch clicks where the holder fell. Frame ratchets follow the moving mirrors. Rising air breathes in the vents, but only for those who stand near one.

In Counterweight, one heavy tooth at 307 Hz means Ember has turned the winch. Two quick teeth at 453 Hz mean Tide. The same castings ring as weights drop away. The rope takes the load a quarter second after the Ram. The climbing chain runs higher than the descending one, then the winch seats as the decks stop.

A strained creak gives up to eight seconds of warning. The wheel lets go overhead. Water rises three seconds later, then quiets as it comes to a stop. Three close blows mark the last stand. Listen for a high click when your crew takes the bridge, a low double knock when the other crew takes it, and one damped tap when neither holds it.

## When nobody fights

With your eyes closed you still know where you are. Nothing hisses. You hear single things that you could point at, with silence between them, and no pause is like the one before.

- **Sluice:** waves lap against the quay and break over the sill, gulls call far out, drops fall in the culverts, a gutter runs for a moment, a gate strains.
- **Heliostat:** wind finds a wire or moans in the throat, hot metal ticks as it shrinks, a bent sheet jumps over, sand runs off.
- **Counterweight:** cables turn in their grooves, a chain settles by a link, the tower strains, a gust passes high up. In the dry sump it drips and laps. Once it floods, the water speaks for itself.
- **Range:** wind passes over the walls and lower through the hammer behind them, bearings tick in the sun, a sheet on the roof of the works jumps over. All of it is rarer and quieter, so that you hear your tools and your steps.

[places.mjs](../tools/sound/places.mjs) makes them for every map, and [scene.ts](../src/audio/scene.ts) decides when and where each one sounds. They stay below a step and above 120 Hz, give way in a fight and lose their voice first.

## The place you hear

A shot sounds like the place it is fired in. The pump hall of Sluice rings for three seconds, a culvert for one, and the quay gives back a single slap. All of it comes from the shape of the map.

- **First reflections** mirror the source in every large wall, also in those that move. Each arrives from its wall, later by its detour. At the edge of Heliostat's plateau the western cliff answers after 305 ms.
- **The echo** belongs to a space: its size, its walls and what they are made of. [The tool](../tools/sound/rooms.ts) sends rays through the level once and writes `generated/rooms.json` with the spaces, places to listen from and the links between them. Its print covers the walls, the places where it began and the first pose of the machines. The build refuses a map that changed since it was heard. The game refuses data that is broken or belongs to another map, and plays without an echo then, as it does without the file. [echo.ts](../src/audio/echo.ts) makes the echo of each space from that when the map loads. Its low notes are the same in both ears, because one ear would otherwise get more of a dull shot by chance.
- **Around a corner** a sound comes through the opening it takes, with less treble for every turn. A dull rest comes straight through the wall. You hear a hidden sound from the side of that opening, also when the rival stands behind the wall on your other side. As soon as their chest, a foot, a shoulder or the top or a side of the helmet is in view, you hear everything they do from where they are, also when they crouch. A beam or a line that already sounds goes over to them within two or three pictures. The host decides by the same seven points whom you see. A blast, a signal or a machine belongs to nobody. It counts as in view when you see it or a point 0.6 m above it. The check for a machine or a signal stops 1.55 m before its middle, because its own casing stands there. So a wall within that distance does not count, which concerns one sound in 5,100. A hidden sound whose opening lies 30 degrees or more aside should be at least 2 dB louder on that side, with all of its echo. So walls, doors and the ring of your own room answer it more quietly than they would in the open. The echo of the next room comes in through its door. The echo of a sound that lasts never depends on where you look. A short sound takes its doors by where the head points when it starts, so the same shot may ring less in the next room when you face another way. Headphones also get the height of a sound. Two speakers only know left and right, so nodding changes nothing there. The checks below measure this at hundreds of places. They are no proof for every place of a map. A turn of the head counts at once on headphones, which fade between directions by themselves. Speakers would click, so there a direction follows with a time constant of 8 ms. One exception is left: when the head turns a picture after a short sound began, what was heard until then came from the old side. A part of the machine that moves into the way closes it, and the sound takes another one or comes dull through the iron.
- **Distance** is in the time, 3 ms per metre, in the treble that the air takes, and in the share of the echo, which grows evenly with every metre. In the hall a shot at 8 m is 3 dB louder than its echo. At 22 m the echo is 8 dB louder than the shot.
- **Floors:** whoever is above sounds thin and bright, whoever is below full and dark. Headphones and speakers both get that. Machines keep their weight.

Loud things fill the hall, steps hardly do. The two last columns of `levels` in [mix.ts](../src/audio/mix.ts) set how much of each group goes into the echo and how many reflections it gets. While a step lands, the echo gives way. A space hangs in the audio graph only while something rings in it. If Chrome counts gaps in the sound, the engine takes back the echo in two steps.

Everything uses native nodes. Guests in a local network have no secure page, and there the browser offers no audio worklet.

## The first 50 milliseconds

| Tool | First contact | Second action |
| --- | --- | --- |
| Riveter | Short hard crack with a riveting hammer in it, the bolt back at 50 and 80 ms | Lower and slower, with a torch burning behind it |
| Breaker | One broad blast with a chisel in its front, then the pump at 0.2 s | No crack, a hollow blow on a drum and the ring of a rim |
| Arc | The snap of a contactor and dry crackle that feeds the beam | A contactor slams and a pawl runs over its teeth |
| Piledriver | A blow on an anvil over a deep column of steam, the ram back at 0.4 s | Two plates that meet |
| Plumbline | A whip crack with a low report 9 ms behind it | Two quiet stops of a lens |
| Ram | Gas first, contact 10 to 14 ms later, the pawl back at 0.3 s | Masonry, a chest plate, struck steel or the teeth of a machine |

A report has three parts that real ones have and a toy has not: a front of less than 2 ms, a push of air below 150 Hz that is gone within a tenth of a second, and silence in which the parts of the machine fall back into place. From 30 m the same tool has another report, without mechanics and with more weight. The Plumbline is faster than sound, so its crack arrives there before its blow. A rivet or rod that passes within 2.4 m of your head snaps and tears the air at its closest point.

A rivet chips a wall. The rod of the Plumbline breaks pieces out of it, and you hear them come down.

A thrown charge is a steel canister, and every floor answers it with its own depth. The harder it lands, the louder and deeper it sounds, so the last small jumps come quieter and closer together until it lies still. What only rolls is silent. The disc of the Breaker rings harder straight into a wall than along it. Its pellets turn at one wall and end at the next, and you hear both. All pellets of a shot that arrive together are one sound with more body, in three sizes, and never nine clicks. The round itself tells of them, once for each shot and wall. So you hear them however long your line is, and not at the wall behind somebody who was hit.

All of this is set at least 3 dB below the quietest step of a rival at the same distance. That is worked out from the levels of the recipes and the mixer, and not measured in a whole fight. Only a charge that lands within its own reach of you, or a disc on its way to your head, comes up to the level of a step. One that an ally threw does not. What counts is whether you can see the place of the contact, and not the thrower. In sight you hear the floor too. Out of sight a charge or a disc is heard alone and roughly placed, and pellets are silent.

## Danger and relief

At 30 shield or less the seal gasps twice per breath. A rupture is a pop with a falling body, a short hole, and then the plates that land. The gasps stop. Five quiet seconds let you listen for pursuit. Refill draws air for as long as it lasts and latches shut. Damage cuts it short.

The attacker hears one confirmation for a volley. Pitch steps up at 25 and 60 damage. A head hit has a second bright tap. A low hammer confirms a kill. Each quick follow-up increases its pitch and weight up to the sixth kill. A trick changes what the hammer strikes. Its one short accent stays below the next hit. The held Breaker, Piledriver and Plumbline seat their catches after 0.95, 1.15 and 1.8 seconds. Their last 100 ms of travel follow the runner's ready counter. Switching away or running out of ammunition suppresses the warning.

Repeated hits soften on the same runner. The last impact under a shield rupture gives way to breaking glass. The rush of a fall and the breath of a vent resume partway through their cycles after combat takes their voices.

The starting gate takes up slack each second, then releases with an exhaust rush. Three strokes mark the last minute. Short rising and falling pairs report a lead change. At the end, the same castings ring longer. On a win a high reed opens 79 ms after the gate hits. The three rising blows reach their top note in just over half a second. A loss settles into the floor. A draw returns to its starting pitch.

## What survives a fight

| Priority, highest first | Audible detail | Voice caps |
| --- | --- | --- |
| Shield, confirmation, machine change | 1.2–1.46 kHz seal, short bright confirmations, 760–920 Hz centre valve | 4, 3, 4 |
| Movement, flight, injury | 3.1–4.2 kHz stud over a low heel, Doppler, armour | 12, 5, 5 |
| Score, items, body | Brass intervals and close mechanical detail | 2, 4, 3 |
| Tools, blast | Weight below 500 Hz and a short broadband attack | 9, 4 |
| Machinery, impacts, handling, single things of a place, background | Rhythm and place between shots | 7, 6, 4, 6, 4 |

The [mixer](../src/audio/mix.ts) ranks up to 32 voices by priority, distance and proximity to the listener. Threats duck gunfire and ambience. While a rival or somebody unseen sets a foot down nearby, whatever the move, impacts, machines and handling step back further than that for 136 ms, and a 74 ms gap opens around 3.57 kHz in everything that competes. In the same 74 ms your own feet and those of your friends step back by 8 dB, because under fire they cover more of a rival's step than the guns do. Neither you nor a friend ever asks for room with a step. A sound that loses its place before it is heard takes its gaps back. Guns keep the weight they have under any threat. Under an alarm or an objective the guns step back further, for 200 ms. The echo steps back equally far for a step and for a signal, each for its own time. Every signal and every step gets its whole time, whichever the engine hears of first. The volume of those signals and of the confirmation of an own hit never gives way, and that of the last minute and of a change of the lead by less than 1 dB. Only the gap around 3.57 kHz takes 9 dB there from the signals and 4 dB from the confirmation and the score. Aim for −18 to −15 LUFS integrated in the fight drill, below −2 dB true peak. Keep at least 3 dB of separation in the stronger ear across the marked contacts.

Use headphones for HRTF. Speakers use equal-power panning.

Behind a wall, the host sends an anonymous sound on one of 16 bearings, in 8 m distance bands. The mixer gives that cue at least one corner, even when the rounded point falls in the open. It takes a way around the corners only if the way fits that bearing and distance and all places nearby agree on it. You hear it from the side of that opening. Otherwise it comes dull and straight from its bearing. Footsteps retain more upper frequencies than gunfire. For 220 ms after nearby fire, a hidden step within 16 m recovers 3 dB and its filter opens by 900 Hz, up to 3.44 kHz straight through the wall. Through an opening it keeps more, as in the open, by its length and its turns. The outermost partial band fades without falling silent.

A page that is put away is silent as a whole, the machines and the warnings of the shield too, also while the map still loads. Its volume comes back with the page. A near miss belongs to the life in which the shot was fired. Every snapshot tells whether the listener lives, the count of deaths and the start of the round. So no near miss crosses a death, a return or a new round, also when the news of it is lost on its way.

On a reveal the visible stride starts afresh. For 90 ms the mixer rejects an overlapping footfall from the other path within 6 m. That can merge two nearby runners at the same instant. Friendly boots are quieter. Own landings are 4.2 dB quieter than a nearby runner's at the same impact speed. A slide, a beam, a tether or a flight of somebody else stops when no snapshot has arrived for a tenth of a second, also an anonymous one. With the next snapshot it takes up again if the source is in view. An anonymous one waits for the next report of the host. Your own slide, wind, steps and charges stop when your own step has stood still that long. A near miss sounds in the picture that tells of the shot. The host puts the shot and its hits into the same snapshot, so a shot that hit you never also passes by. Only if that snapshot is full can a hit follow one later, and then it cannot take the near miss back. Whatever comes from a runner sounds from where the picture shows that runner. Who has left the picture by then is silent, because a sound without a place would be your own.

## Production and checks

The sounds of the core are laid together on [a desk](../tools/sound/desk.mjs) from 66 layers of real recordings: shots, hammers, presses, plates, boots, chains, water. So are the calls of Sluice and Counterweight. [The index](../tools/sound/layers/index.json) holds the source, licence, address and checksum of each one and the place of every cut. All are in the public domain, and [the credits](../licenses/sound.txt) name who made them. Synthetic parts add the push of air, gas, the wind and the few notes. A strike that is meant to sound big blends two takes at different speeds. A small click, a slide or running water is often one recording, under other parts. No single recording of a firearm makes up more than about half of a sound above 300 Hz, so no weapon sounds like a free pack that other games use too.

The recipes are [tools](../tools/sound/tools.mjs), [impacts, blasts and the Ram](../tools/sound/impacts.mjs), [the runner](../tools/sound/runner.mjs), [shield and body](../tools/sound/body.mjs), [signals](../tools/sound/signals.mjs), [the quiet places](../tools/sound/places.mjs), [the running machines](../tools/sound/engines.mjs) and [the calls of two maps](../tools/sound/calls.mjs). All of them are dry, because the map adds the room. The cuts are in the repository, so [the build](../tools/sound/build.mjs) needs no network and gives the same bytes each time. Only after a change to the index, `node tools/sound/cut.mjs <folder>` fetches the originals, checks them and cuts them again. It asks only [the hosts that let programs download](../tools/sound/fetch.mjs). A recorder flattens a shot and adds the place it stood in. So [the press](../tools/sound/press.mjs) shapes the takes of the shots and the heel in time and pitch until they are dry and close. It also computes the pressure at the front of a shot. For every source we checked that the metadata of FSD50K names CC0 as its licence, and noted who uploaded it and the checksum of the file. We also read what the uploaders wrote, and left out recordings that named another source. Most say that they made the recording themselves, but not all do, and we cannot prove it. The signals of Heliostat and the Range are [pure synthesis](../tools/sound/forge.mjs). Every take rises out of silence within half a millisecond, which is too short to soften a blow and long enough not to click. Each package carries mono 48 kHz Opus banks with a time index. The [event adapter](../src/audio/events.ts) handles runners and projectiles. Each map handles its own machine.

Run from the root with Node 22.19 or later, FFmpeg with libopus and the project dependencies. The browser check uses installed Chrome, Edge and Playwright Firefox. Set `ARENA_FIREFOX` for another compatible Firefox executable. Select one browser by appending `chrome`, `msedge` or `firefox`.

The game calls `createAudio`. A missing or refused device returns `silent`. GameLobby verifies file digests. The asset tests check the Ogg streams and cue ranges. Missing files, invalid indexes and cues outside a decoded buffer reject `ready` and stop startup. If the browser refuses a valid file, the other files still play. The mouse prompt tells the player when sound is missing. The console names the file and reason. The engine closes its device on disposal or a failed load. A supplied context stays with its caller.

The loader requests every file as soon as its index arrives. Two decoders work on the core bank while the map decodes alongside it. Each file can start decoding as soon as it passes validation. A bank has 30 seconds from the first decode. After a long frame the timer gives queued replies another turn. Late results never enter the mix. In the handoff check, Chrome and Edge replay the same footfall as the runner becomes visible 50 ms later. Firefox lacks offline suspension, so its check sends both reports at the same instant, then a different runner farther away.

```sh
node tools/heavy.mjs --light 2 -- node tools/sound/build.mjs
node tools/sound/analyse.mjs
node --test "tests/audio/*.test.ts" tests/client/silent.test.ts
node tools/heavy.mjs 3 -- node tests/audio/check.mjs
node tools/heavy.mjs 2 -- node tests/audio/rooms.mjs
node tools/heavy.mjs 3 -- node tests/audio/where.mjs
node tools/heavy.mjs 3 -- node tests/audio/side.mjs --with <folder of another engine> --maps sluice
node tools/heavy.mjs --light 1 -- node tests/audio/turn.mjs
node tools/heavy.mjs 2 -- node tests/audio/load.mjs
```

`analyse.mjs` measures every take after Opus. It holds one take out and asks whether its first 50 ms still find their own tool or floor, and how far the two most similar takes are apart. Give it the folder of an older bank to compare.

Chrome writes the eight-runner render, spectrograms and measurements under `.audit/sound/`. Muted repeats preserve source timing and ducking. Subtracting each from the full mix estimates that cue's contribution. These are band-energy checks. A listener still has to judge timbre and front-to-back localisation.

[rooms.mjs](../tests/audio/rooms.mjs) puts a click into fifteen places and prints the sound beside its echo, the decay per octave and the time and level between the ears. [where.mjs](../tests/audio/where.mjs) works out direction, distance and floor of random bangs from the two ears alone. It is a model with the smallest differences that people notice, and no proof of what somebody hears. [side.mjs](../tests/audio/side.mjs) plays steps, shots, signals, the beam and machines around corners through this engine and older ones, with a head that is still, turns or nods. It counts those on the wrong side with all of their echo and prints how far they lean. Each of these checks opens one browser with two pages at most. [turn.mjs](../tests/audio/turn.mjs) listens for clicks while the head turns fast beside a steady tone. [load.mjs](../tests/audio/load.mjs) plays eight runners in real time, muted, and reads the time of the sound thread from a trace. It needs the computer for itself.

For the longer check, run [capture.ts](../tests/audio/capture.ts) on the simulation machine with the map's navigation present. The capture follows seat zero through seconds 15–75 of an eight-bot match, with host visibility checks at 60 Hz and pictures at 30 Hz. It omits network jitter, prediction and spectator camera changes.

| Map | Capture arguments | Save stdout to | Render command |
|---|---|---|---|
| Sluice | None | `.audit/sound/match.b64` | `node tools/heavy.mjs 4 -- node tests/audio/compare.mjs` |
| Heliostat | `heliostat` | `.audit/sound/heliostat.b64` | `node tools/heavy.mjs 4 -- node tests/audio/compare.mjs sun . heliostat` |

The test bundle meters each group before the output ceiling through a parallel copy of the same mixer. The report compares each group's attack with everything else in the same frequency band, in the stronger ear. Nearby simultaneous members of one group count together. Heliostat has a separate twelve-second replay with time, score and overtime warnings added over the fight. These scripted warnings leave the measured minute untouched.

For a complete match, pass the map ID and `whole` to the capture. Save the result as `.audit/sound/whole-<map>.b64` and run `node tools/heavy.mjs --light 6 -- node tests/audio/compare.mjs long-<map> . whole-<map>`. Sluice uses fast flow, three floods and five minutes. Heliostat uses 120 points and four minutes. The mixer runs continuously through the results. The report includes 400 ms and three-second loudness windows sampled every 100 ms, true peak, and separate groups for visible enemy contacts, hidden contacts, charge bursts and local shield warnings.

Run `node tools/heavy.mjs --light 3 -- node tests/audio/compare.mjs works . machines` for the Storm Gate and Counterweight clips. The gate plays with four nearby footfalls at each position. The window is a deliberate 40 m obstruction test. The actual hall stands 96 m from the gate.

Run `node tools/heavy.mjs --light 2 -- node tests/audio/compare.mjs dish . whole-heliostat opening` for the first 14 seconds of a full Heliostat capture. The dish measurement compares the first landing with the rest of the fight around 426 Hz.

## Design references

The sound language draws on [O'Donnell and Weinland's Halo postmortem](https://www.gdcvault.com/play/350/Audio-Post-Mortem-HALO), [material interactions](https://www.gdcvault.com/play/1012708/Materials-vs-Audio-Object-Interaction), [Quake III footfalls](https://github.com/id-Software/Quake-III-Arena/blob/master/code/cgame/cg_event.c), [Quake Live feedback](https://www.plusforward.net/multipage/?page=5&pid=103685) and [Unreal Tournament's mechanical palette](https://designingsound.org/2010/11/30/jamey-scott-special-unreal-tournament-exclusive-interview/).

[Overwatch's threat mix](https://media.gdcvault.com/gdc2016/Presentations/Lawlor_Neumann_Overwatch_Play_by_Sound.pdf), [Valorant's separation of HRTF and occlusion](https://playvalorant.com/en-us/news/dev/ask-valorant-apr-12/), [Counter-Strike's headphone mode](https://blog.counter-strike.net/2016/12/17260/) and [Web Audio processing costs](https://padenot.github.io/web-audio-perf/) informed the mixer.
