// Plays whole rounds with bots and tells how the light, the vents and the wheels were used.
// node maps/heliostat/trial/rounds.ts [--rounds 12] [--bots 2,4,8] [--skill hard] [--target 60] [--minutes 8] [--seed 1] [--threads 6]
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { sim, lightAt, lit, courses, CONTESTED, clock, worth } from '../sim.ts'
import { stationNames, stations, vents } from '../plan.ts'
import { playRound, type RoundRecord } from '../../../tools/play/round.ts'
import type { MapSim } from '../../../src/map/contract.ts'

import { ensureNav } from '../../../tools/play/maps.ts'
let nav: any = null
export interface Extra {
  hold: number; litKill: number; kill: number; falls: number; machine: number
  empty: number; held: number; contested: number; steps: number
  at: { hold: number[]; contest: number[]; kills: number[]; visits: number[]; first: number[][]; there: number[][] }
  travel: { steps: number; withIt: number }
  calls: number[]; vents: Record<string, number>; reign: number[]; events: number[]; idle: number
  firsts: number[][]; opening: number; spawnHurt: number[]; lights: number[]; born: number[]
}
function instrument(x: Extra): MapSim {
  return { ...sim, rules(o) {
    const inner = sim.rules(o), { step, died, rammed, affect } = inner
    const light = { x: 0, y: 0, z: 0, above: 0, moving: false }
    let visit = { k: -1, first: -1 }, arrived = 0, waiting = -1, reign = 0, who = -1, lastPoint = 0
    const inVent = new Map<string, number>()
    inner.step = world => {
      const before = [...inner.points], s = inner.state
      step.call(inner, world)
      if (!world.live) return
      const t = world.tick
      lightAt(s, t, light)
      x.steps++; if (light.moving) x.travel.steps++
      if (s.holder >= 0) { x.held++; if (light.moving) x.travel.withIt++ } else if (s.holder === CONTESTED) { x.contested++; if (light.moving) x.travel.withIt++ } else x.empty++
      const k = s.to
      if (!light.moving) { if (s.holder >= 0) x.at.hold[k]++; else if (s.holder === CONTESTED) x.at.contest[k]++ }
      if (light.moving) visit.k = -1
      else { if (visit.k !== k) visit = { k, first: -1 }; if (s.holder >= 0) { if (visit.first < 0) visit.first = s.holder; x.firsts[k][s.holder === visit.first ? 0 : 1]++ } }
      const arrival = s.left + courses[s.from][s.to].steps
      if (t === arrival) { x.at.visits[k]++; arrived = t; waiting = k
        const at = stations[stationNames[k]].at
        x.at.there[k].push(world.runners.filter(r => r.alive && Math.hypot(r.x - at[0], (r.y - at[1]) * 1.5, r.z - at[2]) < 9).length) }
      if (waiting >= 0 && s.holder !== -1) { x.at.first[waiting].push((t - arrived) / 120); waiting = -1 }
      inner.points.forEach((p, i) => { if (p > before[i]) x.events.push(t) })
      x.hold += Math.max(0, inner.points.reduce((a, b, i) => a + b - before[i], 0)) * worth.second
      if (inner.points.some((p, i) => p > before[i])) { if (lastPoint) x.idle = Math.max(x.idle, (t - lastPoint) / 120); lastPoint = t }
      if (s.holder >= 0) { if (who !== s.holder) { if (reign > 60) x.reign.push(reign / 120); who = s.holder; reign = 0 } reign++ }
      else if (s.holder === -1) { if (reign > 60) x.reign.push(reign / 120); reign = 0; who = -1 }
      for (const r of world.runners) if (r.alive) for (const [name, v] of Object.entries(vents)) {
        const key = name + r.slot
        if (r.y > v.low + 1.5 && r.y < v.high && r.vy > 3 && Math.hypot(r.x - v.x, r.z - v.z) < v.radius) { if (t - (inVent.get(key) ?? -999) > 120) x.vents[name] = (x.vents[name] ?? 0) + 1; inVent.set(key, t) }
      }
      if (t % 12 === 0) for (const r of world.runners) if (r.alive && lit(light, r)) x.lights.push(r.slot)
    }
    inner.died = (v, k, world, marked) => {
      const before = inner.points.reduce((a, b) => a + b, 0)
      died!.call(inner, v, k, world, marked)
      const got = inner.points.reduce((a, b) => a + b, 0) - before
      if (got === worth.holder) x.litKill++; else if (k) x.kill++
      if (!k) { if (v.y < -10) x.falls++; else x.machine++ }
      if (got === worth.holder && k && !light.moving) x.at.kills[inner.state.to]++
    }
    inner.rammed = (id, r, world) => { const was = inner.state.called; rammed!.call(inner, id, r, world); if (inner.state.called !== was) x.calls[id]++ }
    void affect; void clock
    return inner
  } }
}
interface Job { bots: number; seed: number; skill: string; settings: Record<string, number> }
export function play(job: Job): { record: RoundRecord; extra: Extra; job: Job } {
  const zero = () => stationNames.map(() => 0)
  const extra: Extra = { hold: 0, litKill: 0, kill: 0, falls: 0, machine: 0, empty: 0, held: 0, contested: 0, steps: 0, at: { hold: zero(), contest: zero(), kills: zero(), visits: zero(), first: stationNames.map(() => []), there: stationNames.map(() => []) }, travel: { steps: 0, withIt: 0 }, calls: zero(), vents: {}, reign: [], events: [], idle: 0, firsts: stationNames.map(() => [0, 0]), opening: -1, spawnHurt: [], lights: [], born: [] }
  const record = playRound({ map: instrument(extra), nav, bots: job.bots, skills: job.skill.split('/') as any, seed: job.seed, settings: job.settings, trace: false, watch(w) { if (extra.opening < 0 && w.live) for (const e of w.events) if (e.type === 'hit' && e.attacker >= 0 && e.attacker !== e.slot) extra.opening = (w.tick - w.liveFrom) / 120 } })
  return { record, extra, job }
}
if (!isMainThread) parentPort!.on('message', job => { nav ??= JSON.parse(readFileSync(new URL('../generated/nav.json', import.meta.url), 'utf8')); parentPort!.postMessage(play(job)) })
else if (process.argv[1].endsWith('rounds.ts')) {
  const { values: v } = parseArgs({ options: { rounds: { type: 'string', default: '12' }, bots: { type: 'string', default: '2,4,8' }, skill: { type: 'string', default: 'hard' }, target: { type: 'string', default: '60' }, minutes: { type: 'string', default: '8' }, seed: { type: 'string', default: '1' }, threads: { type: 'string', default: '6' } } })
  await ensureNav('heliostat', 6, t => /PROBLEM/.test(t) && console.log(t))
  const jobs: Job[] = v.bots!.split(',').map(Number).sort((a, b) => b - a).flatMap(bots => Array.from({ length: Number(v.rounds) }, (_, i) => ({ bots, seed: Number(v.seed) + i, skill: v.skill!, settings: { target: Number(v.target), minutes: Number(v.minutes) } })))
  const done: ReturnType<typeof play>[] = [], began = performance.now()
  let next = 0
  await Promise.all(Array.from({ length: Math.min(jobs.length, Number(v.threads)) }, () => new Promise<void>((ok, fail) => {
    const w = new Worker(fileURLToPath(import.meta.url)); w.on('error', fail)
    const go = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else { void w.terminate(); ok() } }
    w.on('message', m => { done.push(m); go() }); go()
  })))
  console.log(`${done.length} rounds in ${((performance.now() - began) / 1000).toFixed(0)} s, skill ${v.skill}, target ${v.target}, ${v.minutes} minutes`)
  const mean = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN
  const mid = (a: number[], q = .5) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : NaN
  const f = (n: number, d = 1) => Number.isFinite(n) ? n.toFixed(d) : '-', pc = (n: number) => f(n * 100, 0) + '%'
  const table: Record<string, string[]> = {}, put = (k: string, s: string) => (table[k] ??= []).push(s)
  const counts = [...new Set(jobs.map(j => j.bots))].sort((a, b) => a - b)
  for (const n of counts) {
    const g = done.filter(d => d.job.bots === n), R = g.map(d => d.record), X = g.map(d => d.extra), sum = (h: (x: Extra) => number) => X.reduce((a, x) => a + h(x), 0)
    const minutes = R.reduce((a, r) => a + r.seconds, 0) / 60, points = sum(x => x.hold) + worth.holder * sum(x => x.litKill), kills = R.flatMap(r => r.kills)
    put('round, minutes (shortest, middle, longest)', `${f(Math.min(...R.map(r => r.seconds / 60)))} ${f(mid(R.map(r => r.seconds / 60)))} ${f(Math.max(...R.map(r => r.seconds / 60)))}`)
    put('rounds ended by the clock, draws', `${R.filter(r => r.seconds > Number(v.minutes) * 60 - 1).length} ${R.filter(r => r.winner === null).length}`)
    put('points from holding / holders down', `${pc(sum(x => x.hold) / points)} ${pc(worth.holder * sum(x => x.litKill) / points)}`); put('holders down per minute, share of the kills', `${f(sum(x => x.litKill) / minutes, 1)} ${pc(sum(x => x.litKill) / (sum(x => x.litKill) + sum(x => x.kill)))}`)
    put('light empty / held / contested', `${pc(sum(x => x.empty) / sum(x => x.steps))} ${pc(sum(x => x.held) / sum(x => x.steps))} ${pc(sum(x => x.contested) / sum(x => x.steps))}`)
    put('light on its way, and somebody in it then', `${pc(sum(x => x.travel.steps) / sum(x => x.steps))} ${pc(sum(x => x.travel.withIt) / sum(x => x.travel.steps))}`)
    put('one hold, seconds (middle, 90%)', `${f(mid(X.flatMap(x => x.reign)))} ${f(mid(X.flatMap(x => x.reign), .9))}`)
    put('longest time without a point, middle', f(mid(X.map(x => x.idle))))
    put('lead changes', f(mean(R.map(r => r.leadChanges))))
    put('second place, share of the winner', pc(mean(R.map(r => { const s = r.tally.map(t => t.points).sort((a, b) => b - a); return s[1] / s[0] }))))
    put('last place, share of the winner', pc(mean(R.map(r => { const s = r.tally.map(t => t.points).sort((a, b) => b - a); return s[n - 1] / s[0] }))))
    put('kills per runner per minute', f(kills.filter(k => k.killer >= 0).length / minutes / n, 2))
    put('falls / by a machine, per round', `${f(sum(x => x.falls) / g.length)} ${f(sum(x => x.machine) / g.length)}`)
    put('kill range, metres (middle, 90%)', `${f(mid(kills.filter(k => k.killer >= 0).map(k => k.range)))} ${f(mid(kills.filter(k => k.killer >= 0).map(k => k.range), .9))}`)
    put('at the new station before the light, runners', f(mean(X.flatMap(x => x.at.there.flat()))))
    put('light arrives to first in it, seconds', `${f(mid(X.flatMap(x => x.at.first.flat())))} ${f(mid(X.flatMap(x => x.at.first.flat()), .9))}`)
    put('wheels turned per minute', f(sum(x => x.calls.reduce((a, b) => a + b)) / minutes, 2))
    put('vent rides per runner per minute', f(sum(x => Object.values(x.vents).reduce((a, b) => a + b, 0)) / minutes / n, 2))
    put('   by vent', Object.keys(vents).map(k => k[0] + k[1] + ' ' + pc(sum(x => x.vents[k] ?? 0) / Math.max(1, sum(x => Object.values(x.vents).reduce((a, b) => a + b, 0))))).join(' '))
    const sight = R.flatMap(r => r.firstSight), hurt = R.flatMap(r => r.firstDamage)
    put('new life to first enemy seen, s (10%, middle)', `${f(mid(sight, .1))} ${f(mid(sight))}`)
    put('new life to first damage, s (10%, middle)', `${f(mid(hurt, .1))} ${f(mid(hurt))}`)
    put('lives shorter than 5 s', pc(kills.filter(k => k.life < 5).length / kills.length))
    put('quiet share, stuck share of life', `${pc(R.reduce((a, r) => a + r.quiet, 0) / R.reduce((a, r) => a + r.alive, 0))} ${f(R.reduce((a, r) => a + r.stuck, 0) / R.reduce((a, r) => a + r.alive, 0) * 100, 2)}%`)
    put('speed m/s, share above running', `${f(mean(R.map(r => r.speed)))} ${pc(mean(R.map(r => r.fast)))}`)
    stationNames.forEach((name, k) => put(`${name}: visits, held, contested, lit kills/min`, `${pc(sum(x => x.at.visits[k]) / sum(x => x.at.visits.reduce((a, b) => a + b)))} ${pc(sum(x => x.at.hold[k]) / sum(x => x.held))} ${pc(sum(x => x.at.contest[k]) / Math.max(1, sum(x => x.at.hold[k] + x.at.contest[k])))} ${f(sum(x => x.at.kills[k]) / Math.max(.01, sum(x => (x.at.hold[k] + x.at.contest[k]) / 7200)))}`))
    put('first holder keeps, ' + stationNames.join(' '), stationNames.map((_, k) => pc(sum(x => x.firsts[k][0]) / Math.max(1, sum(x => x.firsts[k][0] + x.firsts[k][1])))).join(' '))
    put('first damage of a round, s (least, 10%, middle)', `${f(Math.min(...X.map(x => x.opening)))} ${f(mid(X.map(x => x.opening), .1))} ${f(mid(X.map(x => x.opening)))}`)
    put('wheels turned, ' + stationNames.join(' '), stationNames.map((_, k) => sum(x => x.calls[k])).join(' '))
  }
  console.log(''.padEnd(46) + counts.map(c => `${c} runners`.padStart(24)).join(''))
  for (const [k, row] of Object.entries(table)) console.log(k.padEnd(46) + row.map(s => s.padStart(24)).join(''))
  const all: number[] = []; const kills: number[] = []; const stuck: Record<string, number> = {}
  for (const d of done) { for (const x of d.record.places) all.push(x); for (const k of d.record.kills) kills.push(...k.to, ...k.from); for (const s of d.record.stuckAt) { const key = s.map(q => Math.round(q / 2) * 2).join(','); stuck[key] = (stuck[key] ?? 0) + .25 } }
  console.log('stuck most at ' + Object.entries(stuck).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n} s`).join(' | '))
  const plans: Record<string, number> = {}; for (const d of done) for (const [k, n] of Object.entries(d.record.plans)) plans[k] = (plans[k] ?? 0) + n
  const total = Object.values(plans).reduce((a, b) => a + b, 0); console.log('plans ' + Object.entries(plans).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${pc(n / total)}`).join(', '))
  const picks = done.flatMap(d => d.record.pickups), perItem: number[] = []; for (const p of picks) perItem[p.item] = (perItem[p.item] ?? 0) + 1
  const mins = done.reduce((a, d) => a + d.record.seconds, 0) / 60; console.log('pickups per minute ' + sim.level.items.map((it, i) => `${it.kind} ${it.at.map(Math.round)} ${f((perItem[i] ?? 0) / mins, 2)}`).join(' | '))
  const tools: Record<string, number> = {}; let deaths = 0; for (const d of done) for (const k of d.record.kills) { if (k.killer < 0) continue; tools[k.cause] = (tools[k.cause] ?? 0) + 1; deaths++ }
  console.log('kills by ' + Object.entries(tools).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${pc(n / deaths)}`).join(', '))
  console.log('high places, share of the time: ' + ['bellows roof', 'kiln top', 'field west', 'catwalk'].map(name => { let c = 0; for (let i = 0; i < all.length; i += 3) { const [x, y, z] = [all[i], all[i + 1], all[i + 2]]; if (name === 'bellows roof' ? y > 8 && x > 15 && z < -4 : name === 'kiln top' ? y > 8 && x < -12 && z < 10 : name === 'field west' ? y > 4 && z > 17 && x < -1 : x > 24 && z < -1 && y > -1) c++ } return `${name} ${(c / all.length * 300).toFixed(2)}%` }).join(', '))
}
