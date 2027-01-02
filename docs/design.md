# Arena design

This is the working design for the second edition. [VISION.md](../VISION.md) says how it should feel. [architecture.md](architecture.md) says how the code is divided. Numbers here are starting values. Play decides the final ones, and `src/sim/tuning.ts` holds what the game uses.

## The world

Someone built enormous machines to move water, sunlight and weight, and then left. The machines still run. People come to compete inside them. Every map is one such work, and its machine is what makes the map play differently. No text, logos or lore are needed to understand it. You see what the machine does.

Competitors are **runners**. They all wear the same pressure armour and carry tools that were made to maintain the works.

## What makes it Arena

1. **Equal start.** Every life begins with the same armour, the same Riveter, the same Ram. Everything else lies in the arena and can be contested.
2. **Speed is earned.** Anyone can run and jump well in a minute. Turning, slides, wall kicks, ram jumps and tethers add up to routes that take months to learn. The game never takes speed away without a reason.
3. **One button, many answers.** The Ram on your left arm shoves whatever is in front of it. The floor, so you fly. A wall, so you turn. A rocket, so it goes home. A person, so they fall. A valve, so it opens.
4. **Every weapon asks a question about distance.** A stronger weapon is beaten by changing the range, the height or the timing.
5. **The machine is the third player.** Each map has one large moving idea that everyone can see and hear, and that players can influence.
6. **You always know what hit you.** Silhouette, sound and colour are decided before decoration.

## Movement

Units are metres and seconds. The simulation runs at 120 steps per second.

| Action | Rule |
|---|---|
| Run | 7.3 m/s, with a little weight: nine tenths of it after 0.17 s, and a stand within 0.25 s and 0.9 m. No sprint button. |
| Jump | 1.9 m high and one second long. One press is one jump, and a press up to 0.12 s before a landing counts. Two takeoffs are at least a quarter of a second apart. Every landing of a jump costs a fifth of the speed above a run. |
| Jump energy | Every takeoff, off a floor or a wall, costs half of the energy that is left. With all of it a jump has its full height, with half of it 60 percent, with nothing 20 percent. Half a second after the last takeoff it begins to fill. All of it is back 1.5 s after a jump with full energy, 2 s after one with half, and 2.5 s after one with none. Nothing on the screen shows it. |
| Air | Turning while holding forward bends your path, and a quarter less right after a takeoff. Turning with a strafe key gains speed, as skilled players expect. Gains fade above 12 m/s. |
| Low | The eye, the picture of the body and the area that can be hit go down and up together, in every step. The helmet that can be hit leans and nods with the drawn one. A low pipe takes them down at once, and whoever has no room to stand moves as somebody low. You can go low about twice a second, so tapping the key does not spoil anybody's aim. In the air the feet are drawn up by half a metre and the head stays where it is. That takes a crate of 2.7 m, and holding the key at any time up to the top of the jump is soon enough. |
| Slide | Hold low while running. A push at the start, then little friction down a slope and more on the flat: a start from a run ends after 13 m and the fastest that gets the push after 14 m. Who brings more speed from a slope, a fall or the Ram goes further: 19 m from 13 m/s. A metre of height gives the same speed on stairs as on a slope: 4 m down ends at about 12.5 m/s. The next push needs a second on the legs first, running or standing, so slides are for openings, ways down and landings and not for every way. Landing low from high up turns a part of the fall into speed. Jump out of it and keep the speed. |
| Wall kick | Press jump beside a wall in the air. It pushes 1.5 to 3 m away from the wall, and steering takes half a second to win from that push. Up to three before landing, each weaker, never twice in succession off the same wall. The wall has to reach the upper half of the body, so the side of a crate is none. |
| Ledges | A ledge missed by up to 0.4 m is climbed without a stop. |
| Ram jump | Ram the floor. With a jump about 5 m high. |
| Ramps | Jumping on an upward slope adds the climb to the jump. |
| Water | Wading slows. Diving hides you. Nobody swims faster than 5.5 m/s over the ground, averaged over three seconds, and no leap or kick out of the water beats that. Whoever enters faster loses the rest little by little within about two seconds, in the water and in the air after it, also when a Ram or a blast threw them out. |

Every number that decides the feel stands in `src/sim/tuning.ts` with a sentence. `node tools/play/feel.ts --out feel.png` draws the moves as curves, and `--against` shows another copy of the source beside them.

There is no fall damage.

## Staying alive

120 shield and 60 health. The shield is the fight and the body is the finish. The shield starts to return four seconds after the last hit, or five when it is broken, and a whole one fills in two seconds. Health only returns from pickups. The hit that breaks a shield lets at most 30 through to the body, so nobody at full health dies by it. A shield about to fail, a shield breaking and a shield returning each have their own sound. A head hit counts extra once the shield is down.

A perfect Riveter takes the shield in 0.9 seconds and the body in another half, or in a quarter of a second with head hits. The victim has time to turn, move or ram, and whoever broke a shield can finish. [The test](../tests/sim/shield.test.ts) holds the time to kill for every tool.

## Tools

| Tool | Main | Second | Question |
|---|---|---|---|
| **Riveter** (start) | Fast, exact single rivets. 15 damage, 7.5 per second, falling to 7.5 between 20 and 32 m. | A hot rivet that sticks to anything and goes off when shot, for 45 damage and a push. | Can you keep your aim on them? Can you set up the next shot? |
| **Breaker** | Nine fragments of 18 damage in a fixed pattern. They bounce once. | One heavy puck that keeps its speed over three bounces. | Did you get close enough, or read the corner? |
| **Arc** | A continuous beam, 14 m long. It sucks a shield off at 160 damage per second. A body takes 80. | Holds on to a surface and pulls you, for as long as you have charge. | Can you track them, and where will you swing? |
| **Piledriver** | A slug that explodes on contact. 120 damage direct, 3.4 m blast, strong push. | Sets your slug off in the air. | Where will they land? |
| **Plumbline** | A perfectly straight line. 120 damage, 1.8 seconds between shots, passes through people. | Magnifies. | Do they know you are here? |
| **Ram** (everyone) | Pushes you off surfaces, people away, projectiles back and machines into action. It hurts little, 15 damage up close, so it opens a fight and does not end one. Returns after 3.5 seconds. | | Which of its uses do you need most right now? |

Runners carry two charges, thrown along an arc. They bounce and burst after 1.4 seconds or when shot.

**The last enemy who had a part gets the kill.** That is also so when the map takes somebody, or their own blast: a fall, the machine or the water after a hit or a push. A push without damage is a part as well, and so is a hot rivet that sticks. It ends when the shield is full again and they stand or swim, but not within 5 seconds. Thrown over an edge, somebody falls for up to 4 seconds, and for a little longer when they fight it. When a friend strikes the last blow, the enemy who did the most damage gets the kill if that is more than the friend did. Else it is a team kill. No tool of today hurts a friend, so that waits for one that does. A team kill is also a friend's push into the deep or into their own blast when no enemy had a part. It counts for nobody and costs nothing but the life. [The world decides once](../src/sim/world.ts), and the list, the score, the sounds and the rules of every map go by that.

**A streak is one life, a run is four seconds.** A streak counts the kills of a life and ends with it. What a charge does after its owner fell belongs to no streak. A run counts kills that are less than 4 seconds apart, also over an own death. So such a charge and a kill right after the return make a "Double". Both end with the round.

You carry every tool you pick up. Changing tools takes a quarter of a second. Nothing needs reloading.

## Maps are rules

A map brings its place, its machine and its scoring. The core knows nothing about any of them. Every map but the Range can also be played as a deathmatch, alone or in teams. By default the first to 15 kills wins, or the first team to 25. After ten minutes whoever leads wins, and a tie is played on for up to 90 seconds. The rules for that are in the core, the machine rests, and everybody returns wherever it is safe. So whoever wants a plain fight has one on every map, and a new map to fight on gets both for nothing. The Range is the place to practise. Its targets are runners who never fight back, and nothing is counted there.

### Sluice, two teams

A tidal lock on a cold coast. Each team starts in its own chamber, with a pump hall between them. **The water level is the score.** Ram the wheel of a pump to close it. Ram it again to open it for your side. Every pump you hold moves water from your chamber into theirs. When a chamber is full to the red line, that team has lost this flood. The water runs back and everybody starts again. Two floods win the match. The pumps speed up while a flood lasts, so none of them drags on.

The water changes the map. A drained chamber opens the culvert under the wall, a covered way into the hall. A flooded chamber lifts its stair up to the balcony, which gives the losing side the fast high route. Being behind changes how you play.

### Heliostat, free for all

A solar furnace on a high desert plateau. Hundreds of mirrors hold one shaft of sunlight on the arena. **Score by holding the light.** Alone in it, you gain a point each second. With somebody else in it, nobody gains. Bringing the holder down is worth five. No other kill scores, so every fight is about the light. In the light your Ram returns three times as fast, so its holder is hard to catch and impossible to miss.

The light travels between stations on a visible course. A runner can ram a station's mirror to call the light there early. Vents under the plateau throw hot air upward, and mirror frames turn slowly with the sun as moving cover.

### Counterweight, two teams, no returning

A dry dock. Two platforms hang from one great wheel, with a fixed tower between them. **Whoever falls is out until the next round. The last team standing takes the round**, and five rounds take the match.

The living weigh the platforms down. With as many living players on both sides, the platforms hang level, until somebody turns the winch. When one runner falls, that side becomes lighter and rises, and the other sinks. So the team with fewer left gets the high ground, where the shield also returns faster, and the others have to climb the tower to finish it. A Ram on the yellow winch in the tower lifts the own platform one step, until the others turn it back.

The wheel lets go after 22 seconds, or 26 seconds in a duel. Each loss brings that moment up to 8 seconds closer. The wheel always gives 8 seconds of warning. Both platforms sink, and water rises until even the head of the tower is under. Then everybody loses life, wherever they hide. Only a crew that has the bridge in the middle for itself loses nothing, so nobody can wait out a round.

## Look

Weathered engineering in honest daylight. Large simple shapes first, then the joints, bolts and worn edges that make them believable up close.

- **Quiet world, loud players.** Surfaces keep to low saturation and middle brightness. Runners carry the strongest colour and an edge light that separates them from anything behind them.
- **Colour means something.** Team colours are ember `#FF5A36` and tide `#2F9BFF`. Yellow `#FFD02E` marks what a Ram can work. Nothing else in the world may use these at strength.
- **Materials.** Board-marked concrete, glazed tile, painted cast iron, galvanised steel, brass at the places hands have touched, thick glass.
- **Light tells you where to go.** Baked daylight and bounce light, one sharp sun, haze in the depth. Bright openings mark routes.
- **Effects explain.** A blast shows its radius. Smoke clears within a second. Nothing covers the crosshair.
- **Shape before colour.** Every tool and every state must be recognisable in greyscale and by players with colour vision deficiency.

Sluice is a cold, clear coast: low side light, raw concrete, green iron and rust. Heliostat is late sun, pale stone, dark steel and a deep sky. They must feel like the work of the same builders.

## Sound

Sound is half of the awareness. Footsteps, slides, kicks and rams have a direction, a distance and a surface. Every tool is recognisable by its first 50 milliseconds. Your own hits have a sound that rises with damage. The machine of the map is audible everywhere and its state can be heard. Walls muffle. Halls ring.

A shield is a clear skin under pressure, close to the armour. Whole, nobody sees it. Hits leave light and dark lines that spread from their places, at most four at a time, and stay until the shield is filled again. The more there is to see, the sooner it goes. Then it is white for an instant and flies apart in clear plates. As long as it is off, the small lights of the armour are out and its seams let off mist. Light beside dark reads in front of every wall, and no colour of a team or a tool is needed for it. All of this follows what the host says and nothing is guessed, because a burst that did not happen is worse than one that comes a little later.

Whoever loses their own shield sees a pale edge once around the picture and their gauge fly apart. Unless the picture is set to be calm, it also drops a few centimetres and leans away from the hit. No hit ever moves the aim.

## Watching

Whoever watches begins high over the first place of a map and flies freely with the keys of a runner. The camera starts and stops softly, and the wheel sets its speed. It stops at everything that stands still, also at the unseen limits for runners and those that a map has only for the camera, so a map never shows its back. It passes what the machine moves, because a door or a deck would push it.

A click goes along with the runner nearest the middle of the picture, the next with the one after them. A number picks one. The picture is through their eyes with their tool and sight, or from behind. A key for flying lets go right there.

Names, shield and health stand over everybody, also through walls. They get smaller with the distance until only the number is left, so eight of them never cover a fight. H leaves nothing but the picture. Words name the sides and the runners, never "we" or "you", and there are no signs or sounds of an own runner. The keys stand there for ten seconds as the viewer has set them, and go.

## The screen

No menus, no lobby and no settings in the game. The screen shows health and shield, the current tool and its ammunition, the Ram, the state of the machine and who scored. The centre stays empty except for the crosshair. Its arms are dimmer and stand further out while a heavy tool works, and close in the step in which the next shot can leave. The dot between them never changes. What a shot did shows around it: four open corners on a shield, corners that spring apart when it breaks, and a cross on the body. A friend in view wears a white arrowhead, one behind a wall does not.

A small number beside each opponent shows how much damage you deal. Hits within 0.9 seconds of each other become one total, and a kill ends it. It is the damage that the host counts, so a last blow adds only the health that was left. A sign shows what the last blow did: a shield for a hit on the shield, a broken shield when it is gone, a chevron for the head and a diamond for a kill. A hit on the body has no sign. The number never covers the crosshair. You only get one for an opponent you can see, and never for a friend. Where an opponent goes out of sight it stops, soon goes, and until then still counts. You can turn the numbers off in the settings.

After a death the picture looks back once, and shows no opponent whom you could not see from where you fell. With more than three seconds to wait in a team you watch a friend, by default one who has an opponent in view.
