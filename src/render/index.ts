import * as T from 'three'
import type { Match } from 'gamelobby-sdk'
import { EYE, type Frame } from '../types.ts'
import { map } from '../world/index.ts'
import { station } from './station.ts'
import { summit } from './summit.ts'
import { dispenser, robot } from './players.ts'
import { effects } from './effects.ts'

export function createRenderer(canvas: HTMLCanvasElement, match: Match, selfId: string) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  // Only the station casts into this map. Robots have dynamic contact shadows.
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  canvas.addEventListener('webglcontextrestored', () => { renderer.shadowMap.needsUpdate = true })
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(77, 1, .045, 400)
  const spin = summit(scene)
  station(scene)
  const pads = map.pads.map(p => dispenser(scene, p))
  const players = new Map(match.players.filter(p => p.id !== selfId).map(p => [p.id, robot(scene, p, match)]))
  const sparks = effects(scene, camera, selfId)
  let time = 0
  return (frame: Frame, dt: number) => {
    const { self, state } = frame
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
    const w = Math.max(1, Math.round(canvas.clientWidth * ratio))
    const h = Math.max(1, Math.round(canvas.clientHeight * ratio))
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false)
    const fov = 77 + 4 * Math.min(1, self.dashTime * 10)
    if (camera.aspect !== w / h || camera.fov !== fov) {
      camera.aspect = w / h
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    camera.rotation.set(self.pitch, self.yaw, 0, 'YXZ')
    camera.position.set(self.x, self.y + (self.hp > 0 ? EYE : .54), self.z)
    time += dt
    spin(dt)
    pads.forEach((pad, i) => pad(time, state.pads[i]))
    for (const p of state.players) players.get(p.id)?.(p, camera, dt)
    sparks(frame, dt)
    renderer.render(scene, camera)
  }
}
