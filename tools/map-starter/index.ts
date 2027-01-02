// What only this map shows. `kit.plain()` draws the bare shape, until the map has art of its own.
import type { Sign } from '../../src/map/view.ts'
import { wheels } from './plan.ts'
import { clock, height, sim, top, whole, worth } from './sim.ts'

const yellow = '#ffcf5c'

arena({
  sim,
  async view({ THREE, engine, plain, panel, names, slot, audio, newsLine, still }) {
    const place = await plain()
    // When only kills count nobody can turn a wheel, and the core says the rest.
    if (still) return place
    const above: Sign = { x: 0, y: 0, z: 0, color: yellow, full: false, text: 'Column' }
    const turns: Sign[] = wheels.map(([x, y, z]) => ({ x, y: y + 2.4, z, color: yellow, full: false, text: 'Wheel' }))
    // The first things of its own: two yellow wheels that turn when the column wakes.
    const paint = engine.materials.lit({ color: yellow, roughness: 0.5 })
    const rings = wheels.map(([x, y, z]) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.09, 10, 6), paint)
      ring.position.set(x, y, z)
      ring.rotation.y = Math.PI / 2
      ring.castShadow = true
      engine.scene.add(ring)
      return ring
    })
    panel.innerHTML = '<div class="plate" style="padding: .3em .9em"></div>'
    const line = panel.firstElementChild!, say = newsLine()
    // What the place sounds like when nobody fights: single things, each where it hangs or falls.
    const quiet = audio.scene([
      { id: 'links', at: wheels.map(([x, y, z]) => ({ x, y, z })), every: [10, 30] },
      { id: 'gust', at: { x: 0, y: 12, z: 0 }, every: [12, 36] },
    ])

    return {
      goal: 'Raise the column with {ram} on a wheel. Be on it when it reaches the top',
      earns: `A ride to the top is ${worth.ride} point`,
      signs: [above, ...turns],
      prompt: (_, { state, tick }) => tick < state.called + whole ? null : 'Raise the column',
      update(frame) {
        place.update(frame)
        const since = frame.tick - frame.state.called, ready = since >= whole
        above.y = height(since) + 2.6
        above.full = since < top
        for (const sign of turns) sign.hidden = !ready
        for (const ring of rings) ring.rotation.z = Math.min(since, clock.warn) / 120 * 3
        const seconds = Math.ceil((top - since) / 120)
        const text = ready ? 'Ram a wheel' : since < clock.warn ? 'The column wakes' : since < top ? `Top in ${seconds}` : 'It sinks'
        if (line.textContent !== text) line.textContent = text
        // The music of a close end needs the last step and the own lead.
        if (frame.phase === 'live') audio.score(frame.tick, frame.state.end, frame.points[slot] - Math.max(0, ...frame.points.filter((_, i) => i !== slot)))
      },
      event(e, frame) {
        place.event?.(e, frame)
        if (e.type !== 'map' || e.name !== 'top') return
        say(`${e.slot === slot ? 'You ride' : names[e.slot] + ' rides'} to the top`, e.slot)
      },
      dispose() {
        quiet.stop()
        place.dispose()
      },
    }
  },
})
