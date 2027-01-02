# Arena shooter research

Numbers and lessons from earlier arena shooters, for tuning ours. Collected on 30 December 2026. "Now" means `src/sim/tuning.ts` and [design.md](design.md) on that date. All proposals are starting values for playtests.

**Labels**

- **[M] Measured.** Read in game source, game data, official notes or a controlled study.
- **[I] Inferred.** Calculated or concluded from measured values. Perfect-play numbers are upper bounds.
- **[O] Opinion.** A view held by a designer, writer or community.
- **°** Only a search excerpt was seen. The page refused to open. Check it before relying on it.

A label on a table covers the whole table unless a cell says otherwise. Quake 3 values come from id's published source. UT values come from unofficial copies of the shipped scripts. CPM values come from a community port, and Halo tag values from a community reading of the game files.

**Conversions**

| Game | Scale | Basis |
|---|---|---|
| Quake 3, Quake Live, CPM | 32 units = 1 m | Our convention. It makes the 56 unit player 1.75 m tall. |
| UT99 | 52.5 units = 1 m | [Unreal Wiki scale page][ut-scale], community |
| UT2004 | 50 units = 1 m | Same page |
| Halo | 1 world unit = 3.048 m | 10 feet, community convention |

## 1. Movement

### Base values

"Arena first" is the game this research began with. Since then the run is slower and the jump higher. The numbers of today stand in [the design](design.md#movement) and in `src/sim/tuning.ts`.

| | Q3 [M] | CPM [M] | UT99 [M] | UT2004 [M] | Halo 3 [M] | Arena first |
|---|---|---|---|---|---|---|
| Run, m/s | 10.0 | 10.0 | 7.6 | 8.8 | 6.9 forward, 6.1 strafe | 8.1 |
| Ground acceleration, m/s² | 100 | 150 | 39 | 41 | 29 | 89 |
| Ground friction, per s | 6 | 8 | 8 | not read | not read | 6 |
| Stop speed, m/s | 3.1 | 3.1 | – | – | – | 2.6 |
| Air acceleration, m/s² | 10 | 10, or 25 against motion | 35% control | 35% control | not read | 8.1, or 20 against motion |
| Gravity, m/s² | 25 | 25 | 18.1 | 19 | 12.7 [I] | 20.3 |
| Jump speed, m/s | 8.4 | 8.4 | 6.2 | 6.8 | 9.4 [I] | 6.87 |
| Jump height, m [I] | 1.42 | 1.42 | 1.06 | 1.08 (tested) | 3.47 [M] | 1.16 |
| Time in air, s [I] | 0.68 | 0.68 | 0.68 | 0.72 | 1.48 | 0.68 |

Sources: [Q3 constants][q3-pm], [Q3 speed and gravity][q3-main], [CPM port][cpm], [UT99 player][ut99-player], [UT99 zone][ut99-zone], [UT2004 pawn][ut04-pawn], [UT2004 distances][ut-metrics], [Halo tags][halo-tags].

Halo jumps more than twice as long as the others. That is the "floaty" feel. It makes flight predictable and leaves time to aim. It also makes a jumping player an easy target [I]. Reach sits between, with 1.10 s in the air [I].

### Why strafe jumping works

The game does not cap total speed. It caps only the part of your velocity that points where you are pushing. Push at an angle to your motion and that part stays under the cap, so every step adds a little sideways speed. Friction only acts on the ground, so jumping again at once keeps the gain ([Q3 acceleration][q3-accel]) [M].

Speed with perfect turning, from our own model of the formulas [I]:

| Seconds in the air | 0 | 0.68 | 1 | 2 | 3 | 4 | 6 |
|---|---|---|---|---|---|---|---|
| Q3, m/s | 10.0 | 15.3 | 17.3 | 22.3 | 26.4 | 29.9 | 36.0 |
| Arena first, diagonal keys, m/s | 8.1 | 12.4 | 13.9 | 16.4 | 17.5 | 18.0 | 18.4 |
| Arena first, strafe key only, m/s | 8.1 | 10.2 | 11.1 | 13.4 | 15.0 | 16.0 | 17.2 |

- The best angle between motion and push grows from about 50° to 74° as speed rises [I]. That moving target is the skill.
- **Circle jump.** The same effect on the ground, before the first jump. It settles near 12.8 m/s in Q3 within 0.3 s, and near 10.8 m/s in Arena [I].
- Carmack called strafe jumping "an exploitable bug" in 1999. His fix hurt normal running, so it stayed ([.plan][carmack]) [M].
- Classic physics changed slightly with frame rate, so players advise [125 or 250 fps][q3-fps] [O]. A fixed step removes that.

### Techniques

| Technique | Values | Easy to start | Hard to master |
|---|---|---|---|
| CPM air control | Turning with forward held bends the path without losing speed. A strafe key alone uses a 0.94 m/s wish speed with acceleration 70 ([CPM port][cpm]) [M] | Look where you want to go | Choosing keys mid-air to round corners at full speed |
| CPM double and ramp jump | A second jump within about 400 ms adds 3.1 m/s ([port][cpm], [second port][freepromode]) [M]. So 2.7 m high, not 1.4 m [I] | Jump twice at a stair | Finding the ledges that allow it |
| UT dodge | 1.5 × run speed. UT99 covers about 3.9 m [I] and cuts speed to 10% on landing ([script][ut99-dodge]) [M] | One double tap within 0.3 s | Timing it against rockets |
| UT2004 wall dodge, dodge jump | Dodge covers 7.0 m. Dodge plus double jump covers 17.1 m. With a wall dodge, 20.9 m ([community tests][ut-metrics]) [M] | Each move is one input | Chaining three without losing aim |
| Rocket jump | 100 damage pushes 15.6 m/s and self-damage is then halved ([Q3 damage][q3-damage]) [M]. Ideal height 11.6 m [I] | Look down, jump, fire | Angle, health cost and landing under fire |
| Plasma climb | Each splash pushes at most 2.3 m/s, ten times a second. That nearly cancels gravity [I] | Hold fire at a wall | View angle and ammunition |
| Halo crouch jump | Crouching in the air lifts the feet onto a higher ledge [O] | One extra key | Knowing every ledge. Infinite [restored skill jumps][inf-s2] after players asked [M] |
| Halo 5 slide and clamber | Both need forward speed or a ledge. Shields do not recharge while sprinting ([community][halo5]°) | Obvious input | Sliding out of a fight at the right time |
| Halo Infinite Grappleshot | A pickup in multiplayer, with [3 to 5 charges][grapple] [M]. The team says it opened the [middle heights][grapple-dev] [O] | Aim and press | Swinging instead of flying straight |
| Q3 grapple | Constant pull of 25 m/s, slower within 3.1 m ([source][q3-pm]) [M] | Same | Little to master, because the speed is constant [I] |

**Repulsor.** We found no trustworthy numbers for its push or cooldown.

**Where sources disagree.** Quake's movement grew from a bug its author tried to remove. UT2004's lead designer later said double jumps with wall dodges made play too ["airborne"][polge]° and distorted map scale. Players praise both. Large movement needs larger maps [I].

### What this means for Arena

1. **Keep the base.** Run 8.1 m/s, acceleration 11, friction 6 and 0.68 s in the air sit inside the proven range. Stopping takes 0.35 s and 1.1 m.
2. **Keep the limit, but watch the first jump.** Perfect turning reaches 12.4 m/s in one jump, 53% above running. Teach that first gain. Later seconds add little, so limits of 13 and 18.5 suit level design.
3. **Make strafe-only worth choosing.** It is slower than diagonal at every moment. That is right only if it turns more sharply. Test a 90° corner at 13 m/s with both and adjust `strafe` between 70 and 90.
4. **Stop slides from chaining.** Keep the push at 1.7 m/s, the 1.1 s rest and the 10.6 m/s push limit. A slide must never beat good jumping on flat ground.
5. **Halve self-damage.** Blast plus jump now gives about 8.2 m, against 5.2 m for the free Ram jump [I]. Pay for the extra 3 m with about 45 health and shield, not 90.
6. **Swing, not reel.** Keep low gravity on the tether and let speed carry after release. Test `pull` 28 to 34 m/s². A constant pull has no mastery.
7. **Show the skill.** Give fast movement its own wind sound from 11 m/s.

## 2. Combat

### Quake 3 weapons

All values [M] from [weapon timing][q3-refire], [projectiles][q3-missile] and [damage][q3-damage]. Kill times [I] are perfect hits, with the first shot at zero.

| Weapon | Damage | Refire, s | Speed or range | Splash | Kill at 100 + 100 armour |
|---|---|---|---|---|---|
| Machine gun (start) | 7 | 0.10 | instant | – | 29 shots, 2.8 s |
| Shotgun | 11 × 10 | 1.00 | instant | – | 2 shots, 1.0 s |
| Lightning | 8 | 0.05 | 24 m | – | 25 hits, 1.2 s |
| Rocket | 100 | 0.80 | 28.1 m/s | 100 over 3.75 m | 2 hits, 0.8 s |
| Rail | 100 | 1.50 | instant | – | 2 hits, 1.5 s |
| Plasma | 20 | 0.10 | 62.5 m/s | 15 over 0.6 m | 10 hits, 0.9 s |
| Grenade | 100 | 0.80 | 21.9 m/s, 2.5 s fuse | 100 over 4.7 m | 2 hits, 0.8 s |

Armour takes 66% of each hit. Quake Live later used rocket 31 m/s, lightning 6, rail 80 and machine gun 5 per the [community command list][ql-cvars] [M]. The same kill then needs 1.65 s with lightning and 3.0 s with rail [I]. Years of play moved both hitscan specialists **down**.

### Unreal weapons

| Weapon | UT99 [M] | UT2004 [M] |
|---|---|---|
| Shock beam | 40 | 45 every 0.7 s |
| Shock ball | 55 at 19 m/s | 45 at 23 m/s |
| Shock combo (beam hits own ball) | 165 over 4.8 m | 200 over 5.5 m, costs extra ammo |
| Rocket | 75 at 17 m/s, 4.2 m | 90 at 27 m/s, 4.4 m, every 0.9 s |
| Flak | chunks of 16 at 48 m/s | 9 × 13 every 0.9 s |
| Sniper or lightning gun | head hits count extra | 70 every 1.6 s, head × 2 |
| Weapon switch | not read | 0.33 s down + 0.33 s up |

Sources: [UT99 shock][ut99-shock], [UT2004 shock][ut04-shock], [UT2004 weapon base][ut04-weapon] and neighbouring files. The combo is the best model for our hot rivet. Both halves are weak alone. Together they beat every other hit in the set, and the slow ball warns the victim.

### Halo pacing

| | Halo 1 | Halo 2 | Halo 3 | Reach |
|---|---|---|---|---|
| Shield / body | 75 / 75 | 70 / 45 | 70 / 45 | 70 / 45 |
| Shield wait + refill, s | 6 + 4 | 5 + 2 | 5 + 2 | 6 + 3 |
| Precision kill, s | 0.6 | 1.5 | 1.47 | 1.47 |

Source: [community tag reading][halo-tags] [M]. Infinite officially waits [about 5 s][inf-shield]°. From Halo 2 on, the main precision weapon stays close to 1.5 s.

- Shield damage and body damage are two phases. Precision ends the second one, so a clean finish beats spraying [I].
- A Halo 3 melee does 70, exactly one shield [M]. Gun, grenade and melee each solve a part of the kill. Bungie called this the ["golden triangle"][triangle]° [O].
- Infinite replaced a hidden health rule in melee ties with visible trades, because the rule caused ["confusion and frustration"][inf-s2] [M].
- It also weakened the plasma pistol combo because it [reversed fights too easily][inf-s3] [M].

### Splash, push, switching and bodies

- **Splash** [M]. Q3 measures from the edge of the body box and falls in a straight line to zero at the radius. It tests several points for cover, and a direct hit takes no splash on top ([source][q3-splash]). Measuring to the edge makes near misses at the feet count.
- **Push** [M]. Q3 gives 0.156 m/s per point of damage, capped at 200. It aims slightly upward, and a short timer turns off ground friction so the push carries ([source][q3-damage]). Arena now gives 0.127.
- **Switching** [M]. Q3 needs 0.45 s ([source][q3-switch]). CPMA is known for [instant switching][cpma-wiki]° and faster combinations.
- **Body boxes** [M]. Q3 0.94 × 1.75 m. UT99 0.65 × 1.49 m. UT2004 1.0 × 1.76 m. Arena 0.8 × 1.8 m, so a little harder to hit than Quake at a similar speed.
- **Headshots.** Q3 has none. UT gives them only to precision weapons [M]. Infinite and Halo 3 tie them mainly to a broken shield [I].

### The starting weapon

Three known answers to weak spawns:

| Answer | Example | Cost |
|---|---|---|
| Weak start, weapons everywhere | Q3 weapons return after [5 s][q3-main] [M] | The first seconds feel helpless |
| Loadouts | Quake Live 2014. id named spawn strength, movement and item control as [the newcomer barriers][ql-2014] [M] | Regulars [objected][ql-mad], and items lost meaning [O] |
| Strong universal start | Halo's rifle, about 1.5 s | Pickups must be better within a role, or nobody contests them [I] |

Arena chose the third. The trap is visible in our own numbers [I]:

| Tool now | Damage per s | Kill at 100 + 100 | After shield break |
|---|---|---|---|
| **Riveter (start)** | **150** | 10 hits, **1.2 s** (1.07 s with head hits) | 0.53 s |
| Arc | 140 | 29 hits, 1.4 s | 0.70 s |
| Piledriver | 125 | 2 hits, 0.8 s | 1 hit |
| Breaker, all fragments | 95 | 3 hits, 1.9 s | 2 hits, 0.95 s |
| Plumbline | 57 | 3 hits, 3.0 s | 1 head hit |

**The starting tool beats the Breaker in the Breaker's own range.** It also outdamages the Arc and reaches 120 m. Real accuracy changes the gaps, not the order for equal aim. At 40% hits the Riveter needs 3.2 s [I].

Griesemer, who balanced Halo's weapons, gives the method ([slides][griesemer]) [O]. Give every weapon one unique role. Make it overpowered there. Limit it outside that role through its rhythm. His example is the sniper. Players used it at close range too, so its delay went from 0.5 s to 0.7 s. A 0.9 s delay had fixed it but broke the flow. He also advises changes of at least 10%, because smaller ones go unnoticed.

### What this means for Arena

1. **Riveter down a little.** Keep 20 damage up to 25 m and let it fall to 12 at 50 m. That keeps the short duel and hands distance to the Plumbline. If it still dominates, 16 damage gives 13 hits and 1.6 s.
2. **Breaker up.** 12 damage × 9 kills in two full hits, 0.95 s.
3. **Arc up.** 9 per step gives 180 per second and 1.1 s. Its 14 m reach is short beside Quake's 24 m, and that already limits it.
4. **Piledriver speed 30 m/s, blast 3.4 m.** At 26 m/s and 3 m it is slower and smaller than Quake's. Measure from the box edge. Keep 100 direct.
5. **Plumbline stays.** 85 with 1.5 s matches where Quake Live ended. Never let it kill through a full shield.
6. **Raise push to 0.15 m/s per damage** and pause ground friction for 100 to 200 ms after a strong push.
7. **Swap 0.25 s is fast.** Watch Piledriver into Riveter, which can kill in about 0.8 s. If it dominates, test 0.35 s before touching damage.
8. **Shield 4 s + 1.6 s is quicker than any Halo above.** It suits our higher speed. Test 5 s if chases never end. Do not go below 4 s.

## 3. Map flow

### Item clocks

| Item | Q3 [M] | UT99 / UT2004 [M] | Halo 3 MLG [M] | Arena now |
|---|---|---|---|---|
| Ordinary weapon | 5 s, 30 s in team play | – | 10 s rifle, 90 s carbine | 20 to 25 s |
| Power weapon | – | 60 / 120 s | 150 s sniper, 180 s rockets | Plumbline 35 s |
| Small health | 35 s | 20 / 30 s | – | 20 to 30 s |
| Armour | 25 s | 30 / 30 s | – | 40 s |
| Large health or armour | 35 s | 60 to 100 / 60 s | – | – |
| Power-up | 120 s | 120 / 90 s | 120 s | – |

Sources: [Q3 items][q3-items], [Q3 rules][q3-main], UT scripts as above, [MLG settings][mlg].

- Q3 clocks start at pickup. The taker knows the next time and rivals must have heard it. That rewards attention, and it also lets a leader run away with the match. id later put [timers in the world][ql-2014] to help newcomers [M]. Infinite also [shows them][inf-racks]°.
- 25 s and 35 s drift against each other. The order of pickups changes, so routes do not settle into one loop [I].
- Guides disagree on Infinite's power weapons, with 2 or 3 minutes. We found no official number.

### Choosing a spawn

| Game | Rule [M] | Weakness |
|---|---|---|
| Q3 | Random among the half of the points furthest from your death ([source][q3-spawn]) | Ignores where enemies stand or look |
| UT99, UT2004 | A score per point. Large penalties for the last point used and for an enemy who sees it within 38 m or 60 m. Smaller penalty for sharing a zone. Random part up to 3000 ([UT99][ut99-spawn], [UT2004][ut04-spawn]) | Can be steered by someone who knows it [I] |

UT2004 protects a spawn for [2.0 s][ut04-spawn] [M]. Quake Live returns players after [2.1 to 2.4 s][ql-cvars] [M].

### Why celebrated maps work

| Map | Lesson | Known failure |
|---|---|---|
| q3dm6 | Few important items, far apart, and more than two ways to each° [O] | Red armour and mega health together can [lock the map][dm6]° [O] |
| q3dm17 | One platform with great reach but no cover. Jump arcs are predictable, so flight is a risk ([design book][ld-book]) [O] | Rail range dominates. Falling off ends fights without a duel [O] |
| ztn3tourney1 | Many ways to hold control, and as many ways to [make a mistake][ztn]° [O] | Two large items close together make control too easy° |
| DM-Deck16 | One great hall wrapped by a [corridor joined by slopes][deck16] [M]. You can always leave the open and re-enter elsewhere | The hall favours splash from above [I] |
| DM-Morpheus | One movement rule, low gravity, and [three towers of different heights][morpheus] [M]. Identity in one sentence | Everyone in flight is exposed [I] |
| CTF-Face | Two landmarks and one line between them. A raised middle [blocks the view across][face] [M] | Sniping and camping. Yet removing the rifle [hurt it][face-pcg] [O] |
| Blood Gulch | Bases that read at once ([overview][gulch]). Vehicles make the open ground useful [I] | Empty with few players or on foot [I] |
| Lockout | Three levels fold back on themselves and everything feeds the centre. You see enemies [before you can fight them][lockout] [O] | High positions reward waiting [I] |
| Midship | Close to symmetrical and small. The best position is [visible and vulnerable][midship] [M] | Needs well-separated spawns [I] |
| Guardian | [Four areas that look different][guardian], and callouts by colour [M] | Edges punish push weapons [I] |

**q3dm13.** We found no source worth citing. Lockout's designer named q3dm6 as a direct influence, spent about three years on iterations and praised jumps that ["break timings"][lockout] [O].

**Sizes.** We found no measured dimensions or sightlines for these maps. Two hints exist. Quake builders ask for corridors of at least 4 m and prefer [6 m][q3w]° [O]. Infinite's arena motion tracker reaches [18 m][inf-s2] [M].

**Failure modes** [I]

1. A strong position that also holds the strong item.
2. Rooms with one exit.
3. Two key items inside one short route.
4. Long sightlines through a spawn.
5. Height that costs nothing to gain and shows nobody on it.
6. Large movement on a map built for small movement.

### What this means for Arena

1. **Distances from tools** [I]. Aim for most fights at 6 to 20 m. Break ordinary sightlines at 30 m. Allow one or two of 45 to 60 m, always seen from a second angle.
2. **Travel times** [I]. Cross the map in 8 to 10 s at 8.1 m/s, so 65 to 80 m of route. A skilled route should save 25 to 35%.
3. **Corridors 4.5 to 6 m wide and 4 m high.**
4. **Three exits for every strong place,** one of them needing skill. Keep three floor heights at most in one view.
5. **Clocks.** Keep 20, 22, 25 and 35 s, since they already drift. Move the plate from 40 to 30 s. Place it 5 s or more from the Plumbline.
6. **Show the return.** Fill a ring on the pad, visible only in line of sight. Play a sound in its last 2 s.
7. **Spawn score.** Reject points an enemy can see within 40 m. Prefer 20 m or more from enemies. Penalise the last two used. Pick randomly from the best three. Give a losing side no better spawns, because the machine already helps it.
8. **One sentence per map, one landmark per area,** each with its own silhouette, tone and spoken name.

## 4. Feel and feedback

### What the classics did

| Effect | Q3 default [M] | Later change |
|---|---|---|
| Field of view | [90°][q3-cgmain] | UT2004 class default 110 [M]. Competitive guide [up to 120][xonotic] [O] |
| View kick when hurt | 5 to 10°, 0.1 s in and 0.4 s out ([source][q3-kick]) | Quake Live default [0.25 of it][ql-cvars] [M]. Players use 0° |
| View bob | On, up to 0.19 m | Quake Live 0.25 of it [M]. UT cut its factor from 0.016 to 0.006 [M] |
| Landing dip | 0.25, 0.5 or 0.75 m. 0.15 s down, 0.3 s back ([times][q3-cglocal]) | Weapon moves a little extra |
| Stairs | Smoothed over 0.2 s | – |
| Muzzle flash | 0.02 s | Can be switched off |
| Hit sound | One tone, after the server confirms | Quake Live has [three tones by damage][ql-cvars], stacks rapid hits and adds a kill tone [M] |

**Every camera movement the player did not make was reduced later.** Movement of the weapon model survived.

- **Direction of the pitch.** Sources disagree on which Quake Live setting rises with damage. The one we read says the default does.
- **Hit markers.** One critic calls them [a crutch][hitmarkers] and prefers a reaction on the target [O]. Infinite ranked [removes them for grenades][inf-s4], because they reveal hidden players [I].
- **Death.** Infinite shows [who killed you and what they had left][inf-shield]°. "They had 12 left" makes the next life hopeful [I].
- **Cause and effect.** Griesemer wants causality exaggerated and tuning [players can see][griesemer] [O].

### Latency

- 43 CS:GO players were tested from 25 to 125 ms of local latency. Scores were [about 20% higher at 25 ms][lag-local], and the change was linear [M].
- Local latency hurts about [twice as much][lag-both] as the same network latency [M]. Our own pipeline comes before netcode.
- Frame time variation of 4 to 12 ms [looks worse][pacing], although task results did not differ at equal rated smoothness [M].
- Chrome offers mouse input without acceleration through [`unadjustedMovement`][rawmouse]. It can be refused, so it needs a fallback [M].
- Halo Reach predicted the throw animation and waited for the host to release the grenade. The talk asks ["where is the lag?"][reach-net] at every step [M]. Its summary cites 100 ms as the limit for tournament play at close range and 200 ms for casual ([notes][reach-notes]) [O].
- Quake Live compensates [80 ms][ql-cvars] by default [M]. Arena allows 150 ms. A runner covers 1.2 m in that time, so a victim can die well behind a corner [I].

### What this means for Arena

1. **Camera.** Field of view 100° horizontal at 16:9. Bob 0 on the camera. Hurt kick at most 1°, 0.05 s in and 0.15 s out, never while it changes the aim direction. Landing dip 0.05 to 0.12 m over 0.1 + 0.2 s.
2. **Put weight in the tool.** Sway, bob, recoil and landing belong on the model. Keep it in the lower right 20% of the picture and dip it 0.03 to 0.06 m.
3. **Hit tone by damage.** Three steps, rising: below 25, 25 to 59, 60 and up. Merge hits within 50 ms. Shield hits sound glassy and health hits dull. Shield break and kill get their own sounds.
4. **Predict the shot, confirm the hit.** Muzzle, tracer and recoil start in the same frame. The hit tone waits for the authority.
5. **Death line.** Killer, tool, remaining health and shield. Up for the 2 s respawn.
6. **Budget.** Input to picture under 50 ms at 60 Hz and under 30 ms at 144 Hz. Read the mouse as late as possible in the frame. Track the slowest 1% of frames.
7. **Rewind.** Start at 150 ms instead of 200. Log how often a hit lands after the victim reached cover.

## 5. Readability and art direction

- **Order of reading.** Valve ranks team, then class, then weapon. They tested models as [pure silhouettes][tf2-paper] [M].
- **Contrast at the chest.** Bodies run from dark feet to a light chest, because the weapon is there. Rim light replaces dark outlines, the world stays muted, and fine detail is left out ([GDC slides][tf2-gdc]) [M].
- **Shadows go cool, not black** [M].
- **Forced bright enemies.** Quake Live lets players force one enemy model and a flat bright colour. Its default is [green][ql-cvars], and dead bodies darken [M].
- **Team colour against expression.** Infinite replaced coloured armour with [outlines][inf-outline] to allow cosmetics [M]. A later patch made their strength and thickness [adjustable][inf-s2] [M]. Outlines alone were not enough for everyone [I].

What competitive settings remove, and why:

| Removed | Reason |
|---|---|
| Damage blur and red flash | Hides the attacker at the worst moment |
| Muzzle flash and smoke | Covers the crosshair |
| Gibs, coronas, bloom | Movement that is not a player |
| Texture detail | Competes with silhouettes |
| Varied enemy models | One shape is learned faster |
| Weapon model | Covers part of the view |

Sources: [Xonotic's guide][xonotic] [O] and a [Quake Live settings guide][ql-guide]° [O]. Reasons are partly inferred. Esports players also [trade picture quality for frame rate][esports-graphics] [M].

**If experts switch it off, the default was wrong for combat.**

### What this means for Arena

1. **Silhouette test.** Render each runner in black at 10, 25 and 50 m, 1080p. Team, stance and tool must be named within half a second.
2. **Contrast rule.** A runner's chest and edge light differ from any background by at least 25 points of perceptual lightness. Check it in captures of every area.
3. **Saturation.** World at most 0.25, runners and items from 0.7. Keep ember and tide away from lamps, signs and sky. Heliostat's late sun is close to ember and is the main risk.
4. **A second team signal.** Different light pattern on chest and back, since blue and orange still fail in dim light and small sizes.
5. **An enemy brightness setting** in the platform's settings, off by default. If most good players turn it on, raise the default.
6. **Effects.** Muzzle flash at most 0.03 s and 3% of the picture. Nothing within 2° of the crosshair. Smoke at 30% opacity after 0.4 s. Bodies fade to grey at once.
7. **Light leads.** Exits lit brighter than walls. Item pads may use the strongest accents in the room.

## 6. Esports and longevity

Steam players only. Consoles and other launchers are missing, so compare the shape and not the totals.

| Game | Peak | Average, Nov 2026 | Kept [I] |
|---|---|---|---|
| [Quake Live](https://steamcharts.com/app/282440) | 6,154 | 265 | 4.3% |
| [Quake Champions](https://steamcharts.com/app/611500) | 17,332 | 158 | 0.9% |
| [Halo Infinite](https://steamcharts.com/app/1240440) | 256,619 | 1,067 | 0.4% |
| [Halo MCC](https://steamcharts.com/app/976730) | 93,305 | 2,871 | 3.1% |
| [Splitgate](https://steamcharts.com/app/677620) | 67,724 | 15 | 0.02% |

All [M]. Quake Live stayed between about 250 and 285 all year. A small group that owns its servers, rules and weekly cups can last. A large launch does not create one.

**What kept players**

- Skill that stays visible after years. Lockout's jumps are the example its [designer][lockout] gives [O].
- Competence over unlocks, and balance as a means to ["longevity"][griesemer] [O].
- A short loop that varies. Three seconds inside thirty inside three minutes, [never the same twice][half-minute] [O].

**What drove newcomers away**

- id's own list for Quake Live was [spawning weak, movement and item control][ql-2014] [M].
- Its answers were loadouts, held jumping with a speed gain, and timers. They [angered regulars][ql-mad], so a classic ruleset stayed [M]. Changing the game under its loyal players costs more than designing it in from the start [I].

**Lessons per game**

| Game | Lesson |
|---|---|
| Quake Champions | Hero abilities blur an equal start [O]. Its fall has several causes and we found no post-mortem |
| Diabotical | Described as ["hard-core" yet welcoming][diabotical] [O]. That aim alone did not secure a lasting audience [I] |
| Splitgate | One idea explained in a sentence, slower kills, regenerating health and [bots][splitgate] gave a fast start [O]. Its sequel lost [over 90%][splitgate2]° |
| Halo Infinite | Strong play at launch did not hold people [I] |

### What this means for Arena

1. **Bots are the first opponent and the reserve.** Fill to 4 in free for all and 6 in teams. A bot leaves when a friend joins. Three levels, with reaction times near 450, 300 and 200 ms.
2. **Success in ten minutes.** Target for a newcomer: one kill in the first match, a slide jump in the second and a Ram jump in the third.
3. **One ruleset.** No beginner physics. Held jumping, coyote time and ledge help stay on for everybody.
4. **Friends first.** Design for 2 to 8 people who already know each other. The game must be good at 2 and never depend on a queue.
5. **Close matches.** Offer a visible handicap by agreement, such as shield 100 to 150 for the weaker player. Never adjust in secret.
6. **Teach through death.** Show the tool and the remaining health.
7. **Change numbers rarely and by at least 10%.** Publish each change with its reason. No abilities, unlocks or stat upgrades.

## Not verified

- Repulsor values, Infinite's sprint and slide speeds and its official power weapon times.
- Halo 1 gravity, current official CPMA values and all map dimensions and sightlines.
- Anything on q3dm13. First-party post-mortems for Diabotical and Quake Champions.
- Every source marked °. Quake Live values come from a 2026 community list that may include later community defaults.
- Arena figures are calculated from the tuning file. Nobody has played them for this document.

[q3-pm]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/bg_pmove.c#L34-L47
[q3-accel]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/bg_pmove.c#L240-L275
[q3-switch]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/bg_pmove.c#L1484-L1508
[q3-refire]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/bg_pmove.c#L1640-L1705
[q3-main]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/g_main.c#L142-L148
[q3-items]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/g_items.c#L39-L44
[q3-damage]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/g_combat.c#L897-L990
[q3-splash]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/g_combat.c#L1078-L1195
[q3-missile]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/g_missile.c#L528-L669
[q3-spawn]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/g_client.c#L170-L242
[q3-cgmain]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/cgame/cg_main.c#L212-L246
[q3-cglocal]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/cgame/cg_local.h#L43-L53
[q3-kick]: https://github.com/id-Software/Quake-III-Arena/blob/master/code/cgame/cg_playerstate.c#L86
[q3-fps]: https://stripyq.github.io/quakesettings/useful/performance/
[q3w]: https://www.quake3world.com/forum/viewtopic.php?t=50729
[carmack]: https://www.gamers.org/pub/archives/plans/johnc@idsoftware.com/1999-04-24_1999-06-05
[cpm]: https://github.com/ZdrytchX/GPP-1-1/blob/master/src/game/bg_promode.c
[freepromode]: https://github.com/oitzujoey/freepromode
[cpma-wiki]: https://en.wikipedia.org/wiki/Challenge_ProMode_Arena
[ut-scale]: https://unrealarchive.org/wikis/unreal-wiki/Legacy:General_Scale_And_Dimensions.html
[ut-metrics]: https://unrealarchive.org/wikis/unreal-wiki/Legacy:Movement_Metrics_(UT2004).html
[ut99-player]: https://github.com/Slipyx/UT99/blob/master/Botpack/TournamentPlayer.uc#L1637-L1652
[ut99-dodge]: https://github.com/Slipyx/UT99/blob/master/Engine/PlayerPawn.uc#L4108-L4140
[ut99-zone]: https://github.com/Slipyx/UT99/blob/master/Engine/ZoneInfo.uc#L187-L191
[ut99-shock]: https://github.com/Slipyx/UT99/blob/master/Botpack/ShockProj.uc#L17-L58
[ut99-spawn]: https://github.com/Slipyx/UT99/blob/master/Botpack/DeathMatchPlus.uc#L1349
[ut04-pawn]: https://github.com/Deaod/UT2004/blob/master/XGame/xPawn.uc#L1895-L2010
[ut04-shock]: https://github.com/Deaod/UT2004/blob/master/XWeapons/ShockProjectile.uc
[ut04-weapon]: https://github.com/Deaod/UT2004/blob/master/Engine/Weapon.uc
[ut04-spawn]: https://github.com/Deaod/UT2004/blob/master/UnrealGame/DeathMatch.uc#L1325
[polge]: https://beyondunreal.com/articles/beyondunreal-at-e3-steve-polge-on-ut2007
[halo-tags]: https://github.com/devnull9090/mjolnir-core/issues/659
[halo5]: https://halo.fandom.com/wiki/Spartan_Abilities
[grapple]: https://www.halopedia.org/Grappleshot
[grapple-dev]: https://www.gamedeveloper.com/design/here-s-how-the-grappleshot-gave-new-power-to-halo-infinite-s-master-chief-
[inf-shield]: https://support.halowaypoint.com/hc/en-us/articles/24284987877524-Shields-in-Halo-Infinite
[inf-s2]: https://support.halowaypoint.com/hc/en-us/articles/5890104346644-Halo-Infinite-Season-2-Lone-Wolves-Patch-Notes
[inf-s3]: https://support.halowaypoint.com/hc/en-us/articles/13604235246356-Halo-Infinite-Season-3-Echoes-Within-Patch-Notes
[inf-s4]: https://support.halowaypoint.com/hc/en-us/articles/16471139448724-Halo-Infinite-Season-4-Infection-Patch-Notes
[inf-racks]: https://www.tweaktown.com/news/80059/halo-infinite-mp-details-bots-on-any-map-weapon-respawn-timers/index.html
[inf-outline]: https://www.windowscentral.com/halo-infinite-getting-rid-team-colors-multiplayer
[mlg]: https://www.halopedia.org/MLG_(playlist)
[triangle]: https://flamesoffeenix.wordpress.com/2007/07/02/bungie-qa-jaime-griesemer-and-tyson-green/
[griesemer]: https://files.bungie.org/Griesemer_Jaime_DesignInDetail_Sniper.pdf
[half-minute]: https://www.engadget.com/2011-07-14-half-minute-halo-an-interview-with-jaime-griesemer.html
[reach-net]: https://slidetodoc.com/i-shot-you-first-gameplay-networking-in-halo/
[reach-notes]: https://ng.cs.ucl.ac.uk/?p=115
[ql-cvars]: https://www.plusforward.net/multipage/?page=9&pid=103685
[ql-2014]: https://www.pcgamesn.com/quake-live/why-id-are-reworking-quake-live-newcomers-we-have-often-longed-wider-audience
[ql-mad]: https://www.pcgamer.com/quake-live-makes-newbie-friendly-changes-in-latest-update-people-get-mad/
[ql-guide]: https://steamcommunity.com/sharedfiles/filedetails/?id=1265831142
[dm6]: https://www.esreality.com/post/1780303/new-dm6-version-to-test-and-discuss/
[ztn]: https://www.esreality.com/post/2260784/your-5-duel-maps/
[ld-book]: https://book.leveldesignbook.com/process/layout/flow/verticality
[deck16]: https://unrealarchive.org/wikis/the-liandri-archives/DmDeck16.html
[morpheus]: https://unrealarchive.org/wikis/the-liandri-archives/DM-Morpheus.html
[face]: https://unrealarchive.org/wikis/the-liandri-archives/CTF-Face.html
[face-pcg]: https://www.pcgamer.com/on-the-level-facing-worlds-unreal-tournament/
[gulch]: https://www.halopedia.org/Blood_Gulch
[lockout]: https://www.pcgamer.com/the-story-of-halo-2s-iconic-multiplayer-maps-tight-deadlines-a-tiny-team-and-a-visit-from-napoleon-dynamite/
[midship]: https://www.halopedia.org/Midship
[guardian]: https://www.halopedia.org/Guardian_(map)
[hitmarkers]: https://www.pcgamer.com/games/fps/hit-markers-are-an-fps-crutch/
[lag-local]: https://web.cs.wpi.edu/~claypool/papers/csgo-lag-21/
[lag-both]: http://web.cs.wpi.edu/~claypool/papers/csgo-net-local-21/
[pacing]: https://arxiv.org/pdf/2306.01691
[rawmouse]: https://web.dev/articles/disable-mouse-acceleration
[xonotic]: https://xonotic.org/posts/2013/halogenes-newbie-corner-part-6-optimizing-perception/
[esports-graphics]: https://arxiv.org/pdf/2208.11774
[tf2-paper]: https://www.cs.princeton.edu/courses/archive/fall07/cos597B/papers/mitchell-team-fortress.pdf
[tf2-gdc]: https://cdn.fastly.steamstatic.com/apps/valve/2008/GDC2008_StylizationWithAPurpose_TF2.pdf
[diabotical]: https://www.espn.com/gaming/story/_/id/28937190/creating-new-arena-fps-game-diabotical
[splitgate]: https://www.pcgamer.com/splitgate-is-trying-to-bring-back-the-arena-shooter-by-mixing-halo-portal-and-rocket-league/
[splitgate2]: https://tech.yahoo.com/gaming/articles/steam-players-down-over-90-210237880.html
