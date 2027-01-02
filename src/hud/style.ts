// The screen of a machine room: thin rules, engraved numerals, nothing in the middle.
export const style = `
.hud { --plate: rgba(12,16,18,.8); position: absolute; inset: 0; margin: 0 auto; max-width: 190vh; font: 500 clamp(12px, 1.55vh, 26px)/1.15 Bahnschrift, "DIN Alternate", "Roboto Condensed", "Arial Narrow", system-ui, sans-serif;
  font-stretch: 88%; font-variant-numeric: tabular-nums; color: #f6f2ea; text-shadow: 0 0 .22em rgba(8,12,14,.85), 0 .06em .08em rgba(8,12,14,.7); }
.hud > * { position: absolute; }
.hud .hidden { visibility: hidden; opacity: 0 }
.hud .aim { left: 50%; top: 50%; width: 9em; height: 9em; margin: -4.5em; overflow: visible }
.hud .aim { width: round(9em, 2px); height: round(9em, 2px); margin: calc(round(9em, 2px) / -2) } /* Its middle lies between two pixels, so lines of two are sharp. */
.hud .aim * { fill: none; vector-effect: non-scaling-stroke }
.hud .cross { stroke: var(--cross); stroke-width: 2; }
.hud .cross .dot { fill: var(--cross); stroke: none }
.hud .edge { stroke: rgba(6,9,10,.75); stroke-width: 4 }
/* Whoever waits still aims, so a dot between arms never changes. Only they move, because a thinner line or a shift by half a pixel can take their light. */
.hud .waits :is(.edge, .cross) > :not(.dot) { scale: 1.4 }
.hud .waits .cross > :not(.dot) { stroke-opacity: .55 } /* The line alone, so its dark rim stays and no group needs a layer. */
.hud .waits .cross .dot:only-child { fill: none; stroke: var(--cross); stroke-width: 1 }
.hud .mark, .hud .ramming { stroke: currentColor; stroke-width: 2.6; opacity: 0 }
.hud .mark.broke { stroke-width: 3.6 }
.hud .under { stroke: rgba(8,11,13,.8); stroke-width: 5.6 }
.hud .ramming.wait { opacity: 1 }
.hud .signs { left: 50%; top: 50%; width: 0; height: 0 }
.hud .sign { --back: #171b1d; position: absolute; will-change: transform; transition: opacity .15s }
.hud .sign.gone { transition: none }
.hud .sign i { position: absolute; left: -.78em; top: -.78em; width: 1.56em; height: 1.56em; rotate: 45deg; background: rgba(8,12,14,.6) }
.hud .sign i::before { content: ''; position: absolute; inset: .1em; padding: .13em; background: linear-gradient(var(--back), var(--back)) content-box, linear-gradient(currentColor, currentColor) }
.hud .sign b { position: absolute; left: -.6em; width: 1.2em; top: -.52em; text-align: center; font-weight: 700; line-height: 1.1; text-shadow: none }
.hud .sign em { font-style: normal }
.hud .sign svg { position: absolute; left: .05em; top: -.03em; width: 1.1em; height: 1.1em; fill: currentColor }
.hud .sign.full b { color: #10161a }
.hud .sign span { position: absolute; top: 1.15em; left: 0; transform: translateX(-50%); padding: .05em .4em .1em; font-size: .92em; white-space: nowrap; color: transparent; text-shadow: none }
.hud .sign.above span { top: auto; bottom: 1.15em }
.hud .sign .floor { left: -1em; top: -1.9em; width: 2em; height: 1.7em; opacity: 0 }
.hud .sign.lower .floor { top: .2em; transform: scaleY(-1) }
.hud .sign:is(.higher, .lower) .floor { opacity: 1 }
.hud .sign.lower span { top: 1.87em }
.hud .floor path { fill: rgba(8,12,14,.6) }
.hud .floor path + path { fill: currentColor }
.hud .sign.named span { color: #f6f2ea; background: var(--plate); transition: color .15s, background .15s } /* A word goes at once, and only comes slowly. */
.hud .sign[data-way] i { rotate: none; background: var(--back); border: 0 solid var(--back) }
.hud .sign[data-way] i::before { background: none }
.hud .sign[data-way] :is(i, .eight), .hud .sign[data-way]:not(.full) b { color: color-mix(in oklab, currentColor 80%, var(--back)) }
.hud .sign.full i::before { background: currentColor !important }
/* Around the crosshair only the outline of a sign stays. */
.hud .sign :is(.solid, .ring) { transition: opacity .15s }
.hud .sign .ring { left: -1.2em; top: -1.2em; width: 2.4em; height: 2.4em; opacity: 0 }
.hud .sign.thin .ring { opacity: 1; transition: none }
.hud .sign.thin .solid { opacity: 0; transition: none }
.hud .ring path { fill: rgba(8,12,14,.6); fill-rule: evenodd }
.hud .ring path + path { fill: currentColor }
.hud .sign.theirs .ring g:first-child, .hud .sign:not(.theirs) .ring g + g, .hud .sign:not(.full) .ring path:last-child { display: none } /* So that of a full one is twice as heavy. */
.hud .sign .eight { left: -1em; top: -1em; width: 2em; height: 2em; opacity: 0 }
.hud .sign.theirs .eight { opacity: 1 }
.hud .sign.theirs:not([data-way]) i, .hud .sign.theirs i::before { background: none !important }
.hud .eight path { fill: rgba(8,12,14,.6) }
.hud .eight path + path { fill: currentColor }
.hud .eight path + path + path { fill: var(--back) }
.hud .sign.full .eight path:last-child { fill: none }
.hud .sign i::after { content: ''; position: absolute; left: .5em; top: .5em; width: .56em; height: .56em; box-sizing: border-box; border: solid currentColor; border-width: .17em .17em 0 0; opacity: 0 }
.hud .sign[data-way] i::after { opacity: 1 }
.hud .sign[data-way=left] i { left: -1.6em; border-left-width: .82em }
.hud .sign[data-way=right] i { border-right-width: .82em }
.hud .sign[data-way=up] i { top: -1.6em; border-top-width: .82em }
.hud .sign[data-way=down] i { border-bottom-width: .82em }
.hud .sign[data-way=left] i::after { transform: translateX(-1em) rotate(-135deg) }
.hud .sign[data-way=right] i::after { transform: translateX(1em) rotate(45deg) }
.hud .sign[data-way=up] i::after { transform: translateY(-1em) rotate(-45deg) }
.hud .sign[data-way=down] i::after { transform: translateY(1em) rotate(135deg) }
.hud .friend { position: absolute; font-size: max(1em, 14.6px); will-change: transform; opacity: 0 }
.hud .friend svg { position: absolute }
.hud .feed svg { font-size: max(1em, 14.6px); margin: 0 .2em -.02em -.08em }
.hud .damage { left: 50%; top: 50%; width: 0; height: 0 }
.hud .damage div { position: absolute; opacity: 0; will-change: transform }
.hud .damage p { position: absolute; left: 0; top: -.6em; margin: 0; display: flex; align-items: center; gap: .12em; line-height: 1.2; font-size: 1.15em; white-space: nowrap; transform-origin: 0 50%; text-shadow: none }
.hud .damage .left p { left: auto; right: 0; flex-direction: row-reverse; transform-origin: 100% 50% }
.hud .damage b { font-weight: 600; -webkit-text-stroke: .2em rgba(8,12,14,.85); paint-order: stroke fill }
.hud .damage svg { width: 1.05em; height: 1.05em; overflow: visible; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linejoin: round }
.hud .damage path:first-child { stroke: rgba(8,12,14,.85); stroke-width: 7.5 }
.hud .damage .body svg { display: none }
.hud .damage :is(.shield, .broke) { color: #8fe3f5 }
.hud .damage .broke path:last-child { fill: currentColor; stroke-width: 1 }
.hud .damage .head b { font-weight: 700 }
.hud .damage .kill { color: #ff8a70 }
.hud .damage .kill path:last-child { fill: currentColor }
.hud .hurt { left: 50%; top: 50%; width: 0; height: 0 }
.hud .hurt svg { position: absolute; left: -11em; top: -11em; width: 22em; height: 22em; fill: #ff5038 }
.hud .hurt path + path { fill: #ff8466 }
.rim { --red: rgba(190,24,8,.5); position: absolute; inset: 0; opacity: 0; background: linear-gradient(var(--red), transparent 15vh, transparent calc(100% - 15vh), var(--red)), linear-gradient(90deg, var(--red), transparent 15vh, transparent calc(100% - 15vh), var(--red)) }
.rim.held { --red: rgba(8,88,224,.5) }
/* The break of the own shield: light at the very edge and dark inside it, so it stands out from a pale and from a dark place. */
.rim.broke { background: linear-gradient(#e9fbff, rgba(190,236,246,.5) 1vh, rgba(8,20,26,.42) 3vh, transparent 9vh, transparent 91vh, rgba(8,20,26,.42) 97vh, rgba(190,236,246,.5) 99vh, #e9fbff), linear-gradient(90deg, #e9fbff, rgba(190,236,246,.5) 1vh, rgba(8,20,26,.42) 3vh, transparent 9vh, transparent calc(100% - 9vh), rgba(8,20,26,.42) calc(100% - 3vh), rgba(190,236,246,.5) calc(100% - 1vh), #e9fbff) }
.rim.wet { background: linear-gradient(transparent 62%, rgba(70,150,170,.6)) }
.hud .vitals, .hud .carry, .hud .score { text-shadow: none }
.hud .vitals { left: 1.7em; bottom: 1.6em; padding: .8em 1.7em .95em .9em; background: linear-gradient(225deg, transparent calc(.78em - .5px), var(--plate) calc(.78em + .5px)); display: grid; gap: .75em; --shield: #8fe3f5; --health: #f6f2ea }
.hud .gauge { display: grid; grid-template-columns: 2.5em auto 1fr; column-gap: .55em; align-items: end; width: 14em; color: var(--shield) }
.hud .gauge.health { color: var(--health); width: 11.4em }
.hud .gauge svg { grid-row: 1 / 3; width: 2.5em; height: 2.5em; fill: currentColor }
.hud .gauge.health svg { width: 2em; height: 2em; justify-self: center }
.hud .gauge .crack { fill: #10181b; opacity: 0 }
.hud .gauge.down svg path:first-child { fill: rgba(255,122,92,.4) }
.hud .gauge.down .crack { opacity: 1; fill: #ffb09c }
.hud .gauge b { font-size: 2.2em; font-weight: 600; line-height: .9; letter-spacing: -.01em; min-width: 1.7em }
.hud .gauge.health b { font-size: 1.75em; min-width: 2.14em }
.hud .gauge span { font-size: .92em; opacity: .85; padding-bottom: .12em; white-space: nowrap }
.hud .gauge .bar { grid-column: 2 / 4 }
.hud .shield .bar { height: .62em; transform: skewX(-24deg) }
.hud .bar { position: relative; height: .42em; margin-top: .28em; background: rgba(246,242,234,.17) }
.hud .bar i { position: absolute; inset: 0; background: currentColor; transform-origin: 0 50% }
.hud .bar i.late { background: #ff5038; opacity: .85; transition: transform .45s cubic-bezier(.3,0,.2,1) .18s }
.hud .bar i.extra { background: #fff }
.hud .bar .shard { position: absolute; top: 0; bottom: 0; width: calc(20% - 2px); background: #eafcff; opacity: 0 }
.hud .shield .bar::after { content: ""; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent 0 calc(20% - 1.5px), rgba(10,14,16,.6) calc(20% - 1.5px) 20%) }
.hud .gauge.danger, .hud .gauge.down { color: #ff7a5c }
.hud .gauge.filling { color: #d3f7ff }
.hud .carry { right: 1.7em; bottom: 1.6em; padding: .7em .75em .6em .8em; background: linear-gradient(135deg, transparent calc(.64em - .5px), var(--plate) calc(.64em + .5px)); text-align: right }
.hud .carry .ammo { font-size: 2.9em; font-weight: 600; line-height: .95 }
.hud .carry .name { font-size: 1.1em; opacity: .85; margin-bottom: .2em }
.hud .rack { display: flex; justify-content: flex-end; gap: .4em; margin-top: .55em }
.hud .rack span { width: 1.35em; padding: .18em 0 .1em; text-align: center; opacity: .55; border-top: 2px solid currentColor; font-size: .92em }
.hud .rack span.on { opacity: 1 }
.hud .rack span.none { display: none }
.hud .charges { display: flex; justify-content: flex-end; align-items: center; gap: .3em; margin-top: .35em }
.hud .charges i { width: .5em; height: 1em; background: rgba(246,242,234,.24) }
.hud .charges i.on { background: #f6f2ea }
.hud .charges kbd { font: inherit; font-weight: 600; line-height: 1; opacity: .75; margin-right: .1em }
.hud .carry .ammo.dry { animation: dry .24s }
@keyframes dry { 0%, 60% { color: #ff7a5c } }
.hud .score { left: 50%; top: 1.2em; width: max-content; transform: translateX(-50%); display: grid; grid-template-columns: 11em auto 11em; gap: 1.1em; align-items: start; padding: .45em .9em .6em }
.hud .back { position: absolute; inset: 0 }
.hud .back::before { content: ""; position: absolute; inset: 0; background: var(--plate); clip-path: polygon(0 0, 100% 0, 100% calc(100% - .9em), calc(100% - .9em) 100%, .9em 100%, 0 calc(100% - .9em)) }
.hud .side { display: grid; grid-template-columns: 1fr auto; align-items: baseline; gap: .1em .5em }
.hud .side span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right }
.hud .side b { position: relative; font-size: 1.9em; font-weight: 600; line-height: .95; min-width: 1.05em; text-align: right }
.hud .side.other { grid-template-columns: auto 1fr }
.hud .side.other b { order: -1; text-align: left }
.hud .side.other span { text-align: left }
.hud .side .bar { grid-column: 1 / 3; height: .3em; margin: 0 }
.hud .side.team span::before { content: ""; display: inline-block; margin-right: .5em; border: .34em solid transparent; border-left: .55em solid currentColor; border-right: 0 }
.hud .side.own .bar i { transform-origin: 100% 50% }
.hud .side .bar.pips { display: flex; gap: .3em; background: none }
.hud .side.own .bar.pips { flex-direction: row-reverse }
.hud .side .bar, .hud .side .bar u { background: rgba(246,242,234,.2) }
.hud .side .bar u { flex: 0 1 1.5em; height: 100% }
.hud .side .bar u.on { background: currentColor }
.hud .clock { position: relative; min-width: 3.2em; text-align: center; font-size: 1.15em; padding-top: .3em; color: #dfdbd4 }
.hud .clock small { display: block; font-size: .72em; line-height: 1.1; opacity: .8; white-space: nowrap }
.hud .clock.hurry { color: #ff9a80 }
.hud.results .clock span { visibility: hidden } /* What was left of the time helps nobody any more. */
.hud .panel { left: 50%; top: 5.6em; transform: translateX(-50%); min-width: 10em; text-align: center }
/* A line on a plate. Somebody in sight behind it takes the plate away, and an edge that nobody sees on the plate keeps the letters readable. */
:where(.hud .plate) { position: relative }
.hud .plate { isolation: isolate; text-shadow: none }
.hud .plate::before { content: ""; position: absolute; inset: 0; z-index: -1; background: var(--plate) }
.hud .clock span, .hud .clock small, .hud .side span, .hud .side b, .hud .plate { -webkit-text-stroke: .16em rgba(8,12,14,.85); paint-order: stroke fill }
.hud .side b { -webkit-text-stroke-width: .1em }
/* What fades has a layer of its own, and none inside it, so the browser draws nothing anew. */
.hud .fades, .hud .plate::before, .hud .panel > :not(.plate) { will-change: opacity; transition: opacity .15s }
.hud.aside .fades, .hud.aside .plate::before { opacity: .33; transition-duration: .06s }
/* The names, the goal and what the map says can still be read on any ground. The clock and both numbers never fade. */
.hud.aside .clock small, .hud.aside .side span, .hud.aside .panel > :not(.plate), .hud.aside .panel .fades { opacity: .6; transition-duration: .06s }
/* As high as three lines, so the tags at the edge know what is theirs. It has its room beside the news about the others, and in a window too narrow for both it is away while they stand. */
.hud .feed { right: 2em; top: 1.6em; height: 5.5em; width: calc(50% - 27em); transition: opacity .15s; text-align: right; display: flex; flex-direction: column; gap: .3em; align-items: flex-end }
.hud .feed div { padding: .24em .55em; background: var(--plate); text-shadow: none; white-space: nowrap; max-width: 100%; box-sizing: border-box; display: grid; grid-template-columns: minmax(0, auto) auto minmax(0, auto) }
.hud .feed div:has(em:first-child) { grid-template-columns: auto minmax(0, auto) }
.hud .feed span { max-width: 12em; overflow: hidden; text-overflow: ellipsis }
.hud .feed .own { background: rgba(36,43,47,.94); border-left: .28em solid #f6f2ea }
.hud .feed em { font-style: normal; margin: 0 .5em; font-size: .9em }
.hud .feed .own em { opacity: .72 }
@media (max-width: 1100px), (max-aspect-ratio: 5/4) { .hud .feed { top: 5.4em; width: calc(50% - 14.8em) } .hud:has(.news.them p:not(:empty), .panel .plate.them) .feed { opacity: 0; transition: none } }
@media (max-width: 400px), (max-height: 480px) { .hud .feed { display: none } }
.hud .notice { left: 50%; bottom: 25%; transform: translateX(-50%); text-align: center; font-size: 1.25em; white-space: nowrap }
.hud .notice b { display: block; font-size: 1.2em }
.hud .notice kbd { font: inherit; font-weight: 600; margin: 0 .6em 0 -.35em; padding: .08em .45em .02em; color: #15181a; background: #f6f2ea }
.hud .notice, .hud .taken { padding: .3em .8em .35em; background: var(--plate); text-shadow: none; opacity: 0 }
.hud .taken { left: 50%; bottom: 12.5%; transform: translateX(-50%); text-align: center; opacity: 0 }
.hud .count { left: 0; right: 0; top: 24%; text-align: center; font-size: min(6.5em, 17vh); font-weight: 600; line-height: 1 }
.hud .count small { display: table; font-size: .24em; font-weight: 500; margin: .5em auto 0; padding: .3em .8em .35em; background: var(--plate); text-shadow: none }
.hud .count small.gone { display: none }
@media (max-height: 420px) { .hud:has(.count:not(.hidden) small:not(.gone)) .panel { opacity: 0 } }
.hud .prompt { left: 50%; top: 59%; transform: translateX(-50%); display: flex; align-items: center; gap: .6em; padding: .3em .8em .35em .4em; background: var(--plate); text-shadow: none; white-space: nowrap; font-size: 1.15em; transition: opacity .12s }
.hud .prompt.hidden { opacity: 0 }
.hud .prompt kbd, .hud .count kbd, .hud .table kbd { display: inline-block; font: inherit; font-weight: 600; min-width: 1.7em; padding: .12em .45em .06em; text-align: center; color: #15181a; background: #ffd02e }
.hud .prompt kbd { position: relative; background: #6b5c24 }
.hud .prompt i { position: absolute; inset: 0; background: #ffd02e; transform-origin: 0 }
.hud .prompt b { position: relative; font-weight: 600 }
.hud .grab { left: 50%; top: 63%; transform: translateX(-50%); padding: .7em 1.4em .75em; text-align: center; background: var(--plate); text-shadow: none }
.hud .grab b { display: block; font-size: 1.25em; font-weight: 600 }
.hud .grab span { display: block; margin-top: .25em }
.hud .grab span:empty { display: none }
.hud .grab small { display: block; margin-top: .4em; opacity: .75 }
.hud .death { left: 50%; bottom: 20%; transform: translateX(-50%); text-align: center; padding: .7em 1.5em .8em; background: var(--plate); text-shadow: none }
.hud .death b { display: block; font-size: 1.7em; font-weight: 600 }
.hud .death.watch { bottom: 1.6em; padding: .4em 1.1em .5em }
.hud .death.watch b { display: inline; margin-left: .4em; font-size: 1.15em }
.hud .death.watch b + span { display: block; font-size: .92em; opacity: .85 }
.hud .death.watch .line { display: none }
.hud .death .line { height: .28em; margin-top: .55em; background: rgba(246,242,234,.22) }
.hud .death .line i { display: block; height: 100%; background: #f6f2ea; transform-origin: 0 50% }
.hud .net { left: 1.6em; top: 1.3em; opacity: .85; font-size: .92em; white-space: pre }
.hud .trouble { left: 50%; top: max(34%, 13.4em); transform: translateX(-50%); padding: .3em .8em; background: rgba(150,30,14,.72) }
.hud .table { left: 0; right: 0; top: 50%; width: fit-content; min-width: min(44em, 100% - 4.8em); max-width: calc(100% - 4.8em); margin: 0 auto; transform: translateY(-52%); background: rgba(13,17,19,.88); padding: 1.1em 1.4em 1.3em; text-shadow: none }
.hud .table h2 { margin: 0 0 .7em; font-size: 1.8em; font-weight: 600; display: flex; justify-content: space-between; gap: 1em; overflow-wrap: anywhere }
.hud .table h2 span + span { flex: none }
.hud .table .goal { margin: -.7em 0 .35em }
/* The table lets the world through, so no words may stand below it. */
.hud.reading :is(.count, .notice, .death:not(.watch)) { visibility: hidden }
/* Beside the results nothing speaks of the fight any more. Only the score stays with the table. */
.hud.results > :is(.damage, .panel, .feed, .vitals, .carry, .taken, .hurt) { display: none }
.hud .table .goal + .earns { margin-top: 0 }
.hud .table .earns { margin: -.9em 0 .9em; font-size: .92em; opacity: .6; white-space: nowrap }
.hud .table table { border-collapse: collapse; width: 100% }
.hud .table th { font-weight: 500; opacity: .6; text-align: right; padding: .2em .8em; font-size: .92em }
.hud .table td { text-align: right; padding: .34em .8em; border-top: 1px solid rgba(246,242,234,.13); font-size: 1.12em }
.hud .table th:first-child, .hud .table td:first-child { text-align: left; min-width: 15em }
/* Only the first column gives way. In it the names get shorter, and the number of a team, the sign of a bot and the colour stay whole. */
.hud .table td div { display: grid; grid-template-columns: auto minmax(0, auto) auto; justify-content: start; align-items: baseline }
.hud .table td span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.hud .table td i { width: .7em; height: .7em; margin-right: .6em }
.hud .table .own td { background: rgba(246,242,234,.1) }
.hud .table .dead { opacity: .55 }
.hud .table small { opacity: .6; margin-left: .5em }
.hud .total td { font-weight: 600; font-size: 1.25em; border-top: 2px solid currentColor }
.hud .table .total td { min-width: 0 }
.hud .table .total div { grid-template-columns: minmax(0, auto) minmax(0, auto) auto }
.hud .total span + span { margin: 0 .45em 0 1em; font-size: .8em; font-weight: 500 }
.hud .total b { font-size: 1.2em; font-weight: 700; line-height: 1 }
`
