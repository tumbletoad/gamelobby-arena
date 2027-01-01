// Plays the movement of the working parts of one model. Every frame starts from the rest pose and puts the clips on top,
// so a clip can be cut off at any moment. Nothing is allocated while it plays.
import { Mesh, type AnimationClip, type Object3D } from 'three/webgpu'

const Kind = { move: 0, turn: 1, size: 2, morph: 3 } as const
interface Track { part: number; kind: number; times: ArrayLike<number>; values: ArrayLike<number>; width: number; at: number }
interface Part { node: Object3D; rest: Float32Array }
interface Clip { length: number; loop: boolean; tracks: Track[]; time: number; rate: number; weight: number; on: boolean }

const value = new Float32Array(4)
function sample(track: Track, time: number): void {
  const { times, values, width } = track, last = times.length - 1
  let i = track.at
  if (i > last || times[i]! > time) i = 0
  while (i < last && times[i + 1]! <= time) i++
  track.at = i
  const a = i * width
  if (i === last || time <= times[i]!) { for (let k = 0; k < width; k++) value[k] = values[a + k]!; return }
  const f = (time - times[i]!) / (times[i + 1]! - times[i]!)
  for (let k = 0; k < width; k++) value[k] = values[a + k]! + (values[a + width + k]! - values[a + k]!) * f
}

export class Rig {
  readonly nodes = new Map<string, Object3D>()
  private readonly parts: Part[] = []
  private readonly clips = new Map<string, Clip>()
  private readonly shapes: Mesh[] = []

  constructor(root: Object3D, animations: readonly AnimationClip[], loops: readonly string[]) {
    root.traverse(node => { if (node.name && !this.nodes.has(node.name)) this.nodes.set(node.name, node) })
    const known = new Map<Object3D, number>()
    for (const animation of animations) {
      const tracks: Track[] = []
      for (const track of animation.tracks) {
        const dot = track.name.lastIndexOf('.'), node = this.nodes.get(track.name.slice(0, dot)), path = track.name.slice(dot + 1)
        if (!node) continue
        let part = known.get(node)
        if (part === undefined) {
          const { position: p, quaternion: q, scale: s } = node
          known.set(node, part = this.parts.push({ node, rest: new Float32Array([p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z]) }) - 1)
          if (node instanceof Mesh && node.morphTargetInfluences) this.shapes.push(node)
        }
        const kind = path === 'position' ? Kind.move : path === 'quaternion' ? Kind.turn : path === 'scale' ? Kind.size : Kind.morph
        tracks.push({ part, kind, times: track.times, values: track.values, width: track.values.length / track.times.length, at: 0 })
      }
      this.clips.set(animation.name, { length: animation.duration, loop: loops.includes(animation.name), tracks, time: 0, rate: 1, weight: 0, on: false })
    }
  }

  /** Starts a clip, from its beginning if nothing else is asked for. */
  play(name: string, rate = 1, at = 0): void {
    const clip = this.clips.get(name)
    if (!clip) return
    clip.time = at; clip.rate = rate; clip.weight = 1; clip.on = true
    // The newest lies on top.
    this.clips.delete(name)
    this.clips.set(name, clip)
  }
  /** Keeps a loop running, or lets it fade away. */
  hold(name: string, on: boolean): void {
    const clip = this.clips.get(name)
    if (clip) clip.on = on
  }
  stop(): void { for (const clip of this.clips.values()) { clip.on = false; clip.weight = 0 } }

  update(dt: number): void {
    for (const { node, rest: r } of this.parts) {
      node.position.set(r[0]!, r[1]!, r[2]!)
      node.quaternion.set(r[3]!, r[4]!, r[5]!, r[6]!)
      node.scale.set(r[7]!, r[8]!, r[9]!)
    }
    for (const mesh of this.shapes) mesh.morphTargetInfluences![0] = 0
    for (const clip of this.clips.values()) {
      if (clip.loop) clip.weight = clip.on ? Math.min(1, clip.weight + dt / 0.03) : Math.max(0, clip.weight - dt / 0.09)
      if (clip.weight <= 0) { clip.time = 0; continue }
      if (!clip.loop && clip.time >= clip.length) { clip.weight = 0; clip.on = false; continue }
      this.apply(clip)
      // A shot shows its first picture before it moves on.
      clip.time += dt * clip.rate
      if (clip.loop) clip.time %= clip.length
    }
  }

  private apply({ tracks, time, weight: w }: Clip): void {
    for (const track of tracks) {
      sample(track, time)
      const { node } = this.parts[track.part]!
      if (track.kind === Kind.morph) { (node as Mesh).morphTargetInfluences![0]! += value[0]! * w; continue }
      if (track.kind === Kind.turn) {
        const q = node.quaternion, sign = q.x * value[0]! + q.y * value[1]! + q.z * value[2]! + q.w * value[3]! < 0 ? -1 : 1
        q.set(q.x + (value[0]! * sign - q.x) * w, q.y + (value[1]! * sign - q.y) * w, q.z + (value[2]! * sign - q.z) * w, q.w + (value[3]! * sign - q.w) * w).normalize()
        continue
      }
      const v = track.kind === Kind.move ? node.position : node.scale
      v.set(v.x + (value[0]! - v.x) * w, v.y + (value[1]! - v.y) * w, v.z + (value[2]! - v.z) * w)
    }
  }
}
