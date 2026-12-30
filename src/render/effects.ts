import * as T from 'three'
import type { Frame } from '../types.ts'
import { charge, white } from './geometry.ts'

export function effects(scene: T.Scene, camera: T.PerspectiveCamera, selfId: string) {
  const capacity = 720
  const mesh = new T.InstancedMesh(new T.IcosahedronGeometry(1), new T.MeshBasicMaterial(), capacity)
  mesh.frustumCulled = false
  scene.add(mesh)
  const temp = new T.Object3D(), tint = new T.Color()
  const front = new T.Vector3(), back = new T.Vector3(), tail = new T.Vector3(), direction = new T.Vector3()
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  function draw(from: T.Vector3, to: T.Vector3, width: number, color: string) {
    if (mesh.count >= capacity) return
    temp.position.lerpVectors(from, to, .5)
    temp.lookAt(to)
    temp.scale.set(width, width, Math.max(width, .58 * from.distanceTo(to)))
    temp.updateMatrix()
    mesh.setMatrixAt(mesh.count, temp.matrix)
    mesh.setColorAt(mesh.count++, tint.set(color))
  }

  type Particle = { start: T.Vector3; end: T.Vector3; velocity?: T.Vector3; age: number; life: number; width: number; color: string }
  const particles: Particle[] = []
  return ({ events, state }: Frame, dt: number) => {
    mesh.count = 0
    for (const r of state.rockets) {
      front.copy(r)
      direction.copy(r.velocity)
      // Suppress the portion of a just-fired trail that would engulf the camera.
      const clearance = r.owner === selfId ? front.distanceTo(camera.position) - .85 : 2
      if (clearance <= 0) continue
      back.copy(front).addScaledVector(direction, -Math.min(.55, clearance))
      draw(front, back, .21, '#ff6327')
      tail.copy(front).addScaledVector(direction, -Math.min(1.78, clearance))
      draw(back, tail, .116, '#ffc035')
      draw(back, back, .145, '#fffaae')
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]
      p.age += dt
      if (p.age >= p.life) {
        particles[i] = particles[particles.length - 1]
        particles.pop()
      }
    }
    for (const e of events) {
      if (e.kind === 'step' || e.kind === 'charge') continue
      const at = new T.Vector3().copy(e.at)
      const boom = e.kind === 'explosion', shot = e.kind === 'shot'
      const color = charge[e.pickup ?? e.weapon ?? 'dash']
      if (shot && e.end) {
        if (e.weapon === 'rocket') continue
        const end = new T.Vector3().copy(e.end)
        if (e.actor === selfId) {
          const h = Math.tan(camera.fov * Math.PI / 360)
          at.set(.2 * h * camera.aspect, -.32 * h, -1).applyQuaternion(camera.quaternion).add(camera.position)
        } else at.y -= .26
        const rail = e.weapon === 'rail'
        particles.push({ start: at.clone(), end, age: 0, life: rail ? .24 : .085, width: rail ? .084 : .031, color })
        at.copy(end)
      }
      const count = boom ? 46 : e.kind === 'kill' || e.shieldBreak ? 22 : shot ? 4 : 9
      for (let i = 0; i < count && particles.length < capacity; i++) {
        const velocity = new T.Vector3().randomDirection().multiplyScalar((boom ? 12 : 5) * (.35 + Math.random()))
        if (e.kind === 'spawn' || e.kind === 'pickup') velocity.y = Math.abs(velocity.y) + 1.2
        particles.push({
          start: at.clone(), end: at.clone(), age: 0, life: (boom ? .37 : .21) * (.6 + Math.random()), velocity,
          width: boom ? .22 : shot ? .032 : .063, color: i % 4 === 0 ? white : boom ? (i % 2 ? '#ff6026' : '#ffce32') : color,
        })
      }
    }
    for (const p of particles) {
      if (p.velocity) {
        p.velocity.y -= dt * 10
        p.start.addScaledVector(p.velocity, dt)
        p.end.copy(p.start).addScaledVector(p.velocity, .045)
      }
      draw(p.start, p.end, p.width * (1 - p.age / p.life), p.color)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }
}
