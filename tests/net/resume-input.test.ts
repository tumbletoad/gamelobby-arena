import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Input } from '../../src/client/input.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient, cutOff } from '../../src/net/client.ts'
import { unpackInput } from '../../src/net/commands.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { course } from '../sim/yard.ts'
import { match } from './match.ts'

const ms = (tick: number) => tick * 1000 / TICK
const start = 660

// A page can stop drawing while acknowledgements still arrive. The first
// picture back may even belong to an input stream that has just expired.
function trial(pause: 'page' | 'picture' | 'download' | 'upload' | 'lost' | 'away' | 'none', back: number, delay: number,
               keys: (t: number, input: Input) => void, tool?: number,
               seat: 'first' | 'hidden' | 'spectator' | 'fall' | 'restart' | { respawnAt: number; deathAt?: number } = 'first',
               { from = start, fps = 60, change = { at: Infinity, delay } } = {}) {
  const slot = seat === 'hidden' || seat === 'spectator' ? 1 : 0
  const selfId = 'p' + slot
  const m = match(slot + 1), input = new Input(readPreferences({ tool5: 'Digit5', fire: 'Mouse0', alt: 'Mouse2', nextTool: 'WheelDown', ram: 'KeyE', charge: 'KeyG', jump: 'Space', forward: 'KeyW', slide: 'KeyC', sensitivity: 2, zoomSensitivity: 100, fov: 100 }))
  const up: Uint8Array[][] = [], down: { data: Uint8Array; at: number }[][] = []
  const throws: number[] = [], shots: number[] = [], shown: number[] = [], sent = new Set<number>(), waits = new Set<number>()
  const signs = new Set<number>(), guessed: number[] = [], jumped: number[] = [], aim: number[] = []
  let spectatorClicks = 0, returnAt = 0, moved = false
  let spawned = false, t = 0, unscoped = 0, held = 0, clicks = 0, hidden = false
  // The next ping may not have measured the change of route yet.
  const travel = () => t < change.at ? delay : change.delay
  const gap = (at: number) => at >= from && at < back
  const game = new ArenaAuthority(course, m, { update() {}, finish() {}, send(data, to) {
    if (to !== selfId) return
    const at = t + travel()
    if ((pause === 'away' || pause === 'lost') && gap(at)) return
    const delivery = (pause === 'page' || pause === 'download') && gap(at) ? back : at
    const queue = down[Math.ceil(delivery)] ??= []
    queue.push({ data, at: delivery })
  } })
  const client = createClient({ map: course, match: m, selfId, send(data) {
    if (pause === 'upload' && gap(t)) return
    const batch = unpackInput(data)!
    for (const c of batch.commands) if (c.buttons & (Button.fire | Button.ram)) {
      if (!sent.has(c.seq)) aim.push(c.yaw)
      sent.add(c.seq)
    }
    if (returnAt && batch.commands.some(c => c.forward && c.buttons & Button.jump && c.buttons & Button.slide)) moved = true
    if (travel()) (up[Math.ceil(t + travel())] ??= []).push(data)
    else game.input(selfId, data, 0)
  } })
  for (t = 1; t <= back + 240; t++) {
    for (const data of up[t] ?? []) game.input(selfId, data, ms(2 * delay))
    if (slot === 1) Object.assign(game.world.runners[0], { x: 40, y: 0, z: 0, vx: 0, vy: 0, vz: 0 })
    const me = game.world.runners[slot]
    if (t === 560 && slot === 1) Object.assign(me, { x: 10, y: 0, z: 0, vx: 0, vy: 0, vz: 0 })
    if ((typeof seat === 'object' && t === (seat.deathAt ?? 560)) || (seat === 'spectator' && t === 560)) {
      me.alive = false
      me.respawnLeft = seat === 'spectator' ? 5000 : seat.respawnAt - t
    }
    if (t === 560 && tool !== undefined) Object.assign(me, {
      tool, toolNext: tool, owned: 31, ammo: [0, 12, 140, 8, 6], toolWait: 0,
    })
    if (t === 696 && seat === 'fall') me.y = -30
    if (t === 696 && seat === 'restart') game.world.restart(0)
    game.tick(t)
    for (const e of game.world.events) {
      if (e.type === 'fire' || e.type === 'ram') shots.push(t)
      if (e.type === 'throw') throws.push(t)
    }
    for (const { data, at } of down[t] ?? []) client.receive(data, ms(at))
    if (t === back) input.turn(ms(t), 376, 125)
    keys(t, input)
    if (seat !== 'spectator' && t % (TICK / fps) || (pause === 'page' || pause === 'picture' || pause === 'away') && gap(t)) continue
    // At 240 Hz every other picture has no simulation step.
    for (let i = 0; i < (seat === 'spectator' || fps === 240 ? 2 : 1); i++) {
      const f = client.frame(ms(t + i / 2), input)
      if (!f) continue
      if (t >= back && f.spawn) spawned = true
      if (t > 696 && f.spawn) returnAt = t
      if (!f.authorityAlive && (f.self.held & ~held & Button.fire)) spectatorClicks++
      if (t >= start && !f.runners.some(r => r.slot === 0)) hidden = true
      if (t >= start && (f.self.held & ~held & (Button.alt | Button.fire))) clicks++
      held = f.self.held
      input.carry(f.self)
      input.zoomed = f.self.tool === Tool.plumbline && f.self.alive && (f.self.held & Button.alt) !== 0
      if (t >= start && !input.zoomed) unscoped++
      assert.ok(Number.isFinite(f.self.yaw) && Number.isFinite(f.self.pitch))
      if (cutOff(f.net)) signs.add(t)
      if (f.net.recovering) {
        waits.add(t)
        if (f.self.ready[f.self.tool] || f.self.ramWait) guessed.push(t)
      }
      for (const e of f.events) {
        if (e.type === 'fire' || e.type === 'ram' || e.type === 'throw') shown.push(t)
        if (e.type === 'jump') jumped.push(t)
      }
    }
  }
  const selected = game.world.runners[slot].toolNext
  game.dispose()
  client.dispose()
  return { shots, throws, shown, sent, waits, signs, guessed, jumped, aim, selected, unscoped, clicks, hidden, spawned, spectatorClicks, returnAt, moved }
}

function tap(input: Input, t: number, key = 'Mouse0') {
  input.press(ms(t), key, true)
  input.press(ms(t) + 1, key, false)
}

test('a tap on a frozen picture cannot fire on the first new step, even after a zero-step frame', () => {
  const r = trial('page', 724, 0, (t, input) => {
    if (t === 704) tap(input, t)
  })
  assert.equal(r.sent.size, 0)
  assert.deepEqual(r.shots, [])
  assert.deepEqual(r.shown, [])
  assert.ok(r.waits.has(724) && !r.waits.has(740))
})

test('an expired stream cannot show a shot or start a cooldown, and a new press works once', () => {
  const r = trial('picture', 724, 12, (t, input) => {
    if (t === 735 || t === 827) tap(input, t)
    if (t === 735) tap(input, t, 'Space')
  })
  assert.ok(r.jumped.some(t => t >= 736 && t <= 738), 'movement keeps predicting')
  assert.deepEqual(r.guessed, [])
  assert.equal(r.shots.length, 1)
  assert.equal(r.shown.length, 1)
  assert.ok(r.waits.has(736) && !r.waits.has(826))
  assert.ok(r.shown[0] >= 827 && r.shown[0] < r.shots[0], 'ordinary fire predicts again')
})

test('a press actually accepted during recovery fires at once on the wire and is heard once on confirmation', () => {
  const r = trial('picture', 708, 6, (t, input) => { if (t === 709) tap(input, t) })
  assert.equal(r.aim.length, 1)
  assert.notEqual(r.aim[0], 0)
  assert.equal(r.shots.length, 1)
  assert.ok(r.shots[0] < 724, 'no input buffer')
  assert.equal(r.shown.length, 1)
  assert.ok(r.shown[0] >= r.shots[0] + 6)
  assert.ok(r.waits.has(710))
  assert.deepEqual(r.guessed, [])
})

test('a held Ram needs a new edge, including a release and press between two steps', () => {
  const r = trial('page', 754, 6, (t, input) => {
    if (t === 704) input.press(ms(t), 'KeyE', true)
    if (t === 805) {
      input.press(ms(t), 'KeyE', false)
      input.press(ms(t) + 1, 'KeyE', true)
    }
  })
  assert.equal(r.shots.length, 1)
  assert.equal(r.shown.length, 1)
  assert.ok(r.shown[0] >= 805 && r.shown[0] < r.shots[0])
})

test('a long lost upload keeps the real warning through resets and yields to healthy input', () => {
  const r = trial('upload', 1260, 12, (t, input) => {
    if (t === 1060 || t === 1411) tap(input, t)
  })
  for (let t = 900; t < 1260; t += 2) assert.ok(r.signs.has(t), 'missing warning at ' + t)
  assert.ok(!r.waits.has(1410) && !r.signs.has(1410))
  assert.equal(r.shots.length, 1)
  assert.equal(r.shown.length, 1)
  assert.ok(r.shown[0] >= 1411 && r.shown[0] < r.shots[0])
})

test('a held Plumbline keeps its scope and sensitivity through a page or snapshot pause', () => {
  for (const [kind, back] of [['picture', 690], ['page', 690], ['download', 690], ['page', 754], ['download', 754]] as const) {
    const r = trial(kind, back, 12, (t, input) => {
      if (t === 600) input.press(ms(t), 'Mouse2', true)
    }, Tool.plumbline)
    assert.equal(r.unscoped, 0, kind + ' at ' + back)
    assert.ok(r.waits.size > 0)
  }
})

test('the second wheel notch counts from the first during recovery', () => {
  const r = trial('download', 700, 3, (t, input) => {
    if (t === 687 || t === 693) tap(input, t, 'WheelDown')
  }, Tool.riveter)
  assert.ok(r.waits.has(688))
  assert.equal(r.selected, Tool.arc)
})

test('a pause does not release the trigger held through a respawn', () => {
  for (const kind of ['page', 'picture', 'upload'] as const) {
    const r = trial(kind, kind === 'upload' ? 750 : 690, 6, (t, input) => {
      if (t === 600 || t === 850) input.press(ms(t), 'Mouse0', true)
      if (t === 846) input.press(ms(t), 'Mouse0', false)
    }, undefined, { respawnAt: 640 })
    assert.ok(r.shots.length > 0 && r.shots[0] >= 850, kind)
    assert.ok(r.shown.length > 0 && r.shown[0] >= 850, kind)
  }
})

test('a Plumbline drawn just before a stall stays in view while the switch is in flight', () => {
  const r = trial('download', 708, 6, (t, input) => {
    if (t === 650) tap(input, t, 'Digit5')
    if (t === 656) input.press(ms(t), 'Mouse2', true)
  }, Tool.riveter)
  assert.ok(r.waits.size > 0)
  assert.equal(r.unscoped, 0)
})

test('a hidden lower seat cannot repeat a detonation or a spectator click', () => {
  for (const seat of ['hidden', 'spectator'] as const) {
    const r = trial('download', 690, 6, (t, input) => {
      if (t === 620) input.press(ms(t), seat === 'spectator' ? 'Mouse0' : 'Mouse2', true)
    }, Tool.piledriver, seat)
    assert.ok(r.hidden && r.waits.size > 0)
    assert.equal(r.clicks, 0, seat)
  }
})

test('letting go and pressing again while the upload is down still counts after spawn', () => {
  const r = trial('upload', 750, 6, (t, input) => {
    if (t === 580 || t === 684) input.press(ms(t), 'Mouse0', true)
    if (t === 672) input.press(ms(t), 'Mouse0', false)
  }, undefined, { respawnAt: 640 })
  assert.ok(r.shots.length > 0 && r.shots[0] >= 750)
})

test('a scope held until respawn cannot fire the new weapon when the upload returns', () => {
  const back = 750, delay = 6
  const r = trial('upload', back, delay, (t, input) => {
    if (t === 580) input.press(ms(t), 'Mouse2', true)
  }, Tool.plumbline, { respawnAt: back + delay })
  assert.deepEqual(r.shots, [])
  assert.deepEqual(r.shown, [])
})

test('pressing the trigger while dead just before a picture pause keeps it blocked through spawn', () => {
  const r = trial('picture', 690, 24, (t, input) => {
    if (t === 652) input.press(ms(t), 'Mouse0', true)
  }, undefined, { respawnAt: 680 })
  assert.deepEqual(r.shots, [])
  assert.deepEqual(r.shown, [])
})

test('dying after uploads stop cannot turn a held scope into an attack on the next life', () => {
  const r = trial('upload', 927, 3, (t, input) => {
    if (t === 580) input.press(ms(t), 'Mouse2', true)
  }, Tool.plumbline, { deathAt: 696, respawnAt: 936 })
  assert.deepEqual(r.shots, [])
  assert.deepEqual(r.shown, [])
})

test('a stream reset can hide a whole life or a new round, but never turn a hold into a new shot', () => {
  for (const seat of ['fall', 'restart'] as const) for (const key of ['Mouse0', 'Mouse2']) {
    const r = trial('away', 1050, 6, (t, input) => {
      if (t === 580 || t === 1200) input.press(ms(t), key, true)
      if (t === 1190) input.press(ms(t), key, false)
    }, key === 'Mouse2' ? Tool.plumbline : Tool.riveter, seat)
    assert.ok(r.spawned, seat + ' ' + key)
    for (const list of [r.shots, r.shown]) {
      const after = list.filter(t => t >= 1050)
      assert.ok(after.length && after[0] >= 1200, seat + ' ' + key + ' ' + after)
    }
  }
})

test('a short loss near the input limit leaves ordinary shot spacing alone', () => {
  const r = trial('lost', 676, 15, (t, input) => {
    if (t === 680) input.press(ms(t), 'Mouse0', true)
  })
  assert.equal(r.waits.size, 0)
  assert.deepEqual(r.shown.slice(0, 4), [682, 698, 714, 730])
})

// At a 300 ms round trip, the last place in the queue can go to the
// first of two steps in one frame. The next picture has room again.
test('a brief full queue keeps a click and the aim it was made with', () => {
  const r = trial('download', 682, 18, (t, input) => {
    if (t === 679) tap(input, t)
  })
  assert.ok(r.signs.has(680) && !r.waits.size)
  assert.deepEqual(r.aim, [0]) // The mouse turned as the line cleared.
  assert.equal(r.shots.length, 1)
  assert.equal(r.shown.length, 1)
})

test('a brief full queue keeps the selected tool', () => {
  const r = trial('download', 682, 18, (t, input) => {
    if (t === 679) tap(input, t, 'Digit5')
  }, Tool.riveter)
  assert.equal(r.selected, Tool.plumbline)
})

test('a brief full queue does not end a held second trigger', () => {
  const hold = (t: number, input: Input) => {
    if (t === 580) input.press(ms(t), 'Mouse2', true)
  }
  const ordinary = trial('none', 682, 18, hold)
  const r = trial('download', 682, 18, hold)
  assert.ok(r.shots.some(at => at > 682))
  assert.deepEqual(r.shots, ordinary.shots)
})

test('a longer route keeps two presses on separate steps at their own aim', () => {
  for (const fps of [30, 60, 120]) for (const key of ['Mouse0', 'KeyE']) {
    const r = trial('download', 682, 18, (t, input) => {
      if (t === 665) tap(input, t)
      if (t === 670) input.turn(ms(t), 329, 0)
      if (t === 674) tap(input, t, key)
    }, undefined, 'first', { fps, change: { at: 570, delay: 27 } })
    assert.ok(r.signs.size, `${fps} Hz never filled the ordinary queue`)
    assert.equal(r.sent.size, 2)
    assert.notEqual(r.aim[0], r.aim[1])
    assert.ok(r.shown[0] >= 665 && r.shown[0] <= 665 + TICK / fps, 'first click in the next picture')
    // The second primary press is still on cooldown. A Ram should go through.
    assert.equal(r.shots.length, key === 'KeyE' ? 2 : 1)
  }
})

test('a tap on a stalled full queue cannot fire when the line returns', () => {
  const r = trial('download', 820, 18, (t, input) => {
    if (t === 710) tap(input, t)
  })
  assert.ok(r.waits.has(710))
  assert.deepEqual(r.shots, [])
  assert.deepEqual(r.shown, [])
})

test('a full queue before the first acknowledgement cannot keep a tap for the next stream', () => {
  const r = trial('download', 682, 18, (t, input) => {
    if (t === 520) tap(input, t)
  }, undefined, 'first', { from: 26 })
  assert.ok(r.signs.has(520) && r.waits.size)
  assert.deepEqual(r.shots, [])
  assert.deepEqual(r.shown, [])
})

test('a full queue cannot carry a spectator click into the next life', () => {
  // The guest still sees the fall at 696. The host has already respawned at 937.
  const r = trial('download', 966, 18, (t, input) => {
    if (t === 963) tap(input, t)
  }, undefined, 'fall', { from: 944 })
  assert.ok(r.signs.has(964) && r.spawned)
  assert.deepEqual(r.shots, [])
  assert.deepEqual(r.shown, [])
})

test('one charge stays one through a lost upload or a stream reset until a fresh press', () => {
  for (const gap of [24, 72, 148]) {
    const again = start + gap + 200
    const r = trial('upload', start + gap, 15, (t, input) => {
      if (t === 580 || t === again) input.press(ms(t), 'KeyG', true)
      if (t === again - 20) input.press(ms(t), 'KeyG', false)
    })
    assert.deepEqual(r.throws.filter(t => t < again), [599])
    assert.equal(r.throws.filter(t => t >= again).length, 1)
  }
})

for (const rtt of [40, 300]) for (const key of ['Mouse0', 'Mouse2', 'KeyE', 'KeyG']) {
  test('spectator tap and hold stay out of the next life at ' + rtt + ' ms, ' + key, () => {
    // The fall at 696 ends at 937. The first snapshot of the new life leaves at 938.
    const delay = rtt * TICK / 2000, first = Math.ceil((938 + delay) / 2) * 2
    for (const hold of [false, true]) {
      const r = trial('none', 936, delay, (t, input) => {
        if (t === 933) {
          if (hold) input.press(ms(t), key, true)
          else tap(input, t, key)
        }
        if (t === first + 1) {
          if (hold) input.press(ms(t), key, false)
          tap(input, t, key)
        }
      }, undefined, 'fall')
      assert.equal(r.returnAt, first)
      const actions = [...r.shots, ...r.throws]
      assert.equal(actions.length, 1)
      assert.ok(actions[0] >= first + delay, 'only the fresh press can reach the host')
      assert.deepEqual(r.shown, [first + 2], 'one immediate prediction')
    }
  })
}

test('spectator clicks still change view locally and movement can stay held through a return', () => {
  const r = trial('upload', 942, 18, (t, input) => {
    if (t === 760 || t === 924) input.press(ms(t), 'Mouse0', true)
    if (t === 790) input.press(ms(t), 'Mouse0', false)
    if (t === 924) for (const key of ['KeyW', 'Space', 'KeyC']) input.press(ms(t), key, true)
  }, undefined, 'fall', { from: 920 })
  assert.equal(r.spectatorClicks, 2)
  assert.ok(r.moved)
  assert.deepEqual(r.shots, [])
  assert.deepEqual(r.shown, [])
})

test('an unsampled spectator tap cannot fire a frame after returning', () => {
  const r = trial('none', 936, 18, (t, input) => {
    // The click is in the queue when the first living picture is requested.
    // At 240 Hz that picture has no simulation step.
    if (t === 956) tap(input, t, 'KeyG')
  }, undefined, 'fall', { fps: 240 })
  assert.equal(r.returnAt, 956)
  assert.deepEqual(r.throws, [])
  assert.deepEqual(r.shown, [])
})
