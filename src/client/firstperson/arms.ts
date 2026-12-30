// The own arms. They follow the grips of the tool, and the left one leaves it for the Ram and for a charge.
// All lengths come from the model of the runner, so a change of its body needs no change here.
import { Matrix4, Quaternion, Vector3, type Object3D } from 'three/webgpu'
import { feel } from './tuning.ts'

const deg = Math.PI / 180
type Curl = readonly number[]
interface From { readonly elbow: readonly number[]; readonly shoulder: readonly number[] }
const blend3: [number, number, number] = [0, 0, 0]
function mix(a: readonly number[], b: readonly number[], t: number) {
  for (let i = 0; i < 3; i++) blend3[i] = a[i]! + (b[i]! - a[i]!) * t
  return blend3
}
interface Limb {
  sign: number
  upper: Object3D; fore: Object3D; hand: Object3D; twist: Object3D | undefined
  a: number; b: number
  shoulder: Vector3
  /** From the grip to the wrist, in the frame of the grip. */
  wrist: Vector3
  /** The hand in the frame of the grip. */
  held: Quaternion
  /** From the frame of the eye into the frame of the bone above the upper arm, which never moves. */
  into: Matrix4
  above: Quaternion
  elbow: Vector3
  fingers: { node: Object3D; rest: Quaternion; index: number; joint: number }[]
}

const x = new Vector3(), y = new Vector3(), z = new Vector3(), u = new Vector3(), f = new Vector3(), wrist = new Vector3(), elbow = new Vector3(), from = new Vector3()
const m = new Matrix4(), upper = new Quaternion(), fore = new Quaternion(), hand = new Quaternion(), q = new Quaternion(), axis = new Vector3()

export class Arms {
  readonly root: Object3D
  private readonly right: Limb
  private readonly left: Limb
  private readonly ramHead: Object3D | undefined
  private readonly ramVent: Object3D | undefined
  private readonly ramRest = new Vector3()

  /** `root` must not have a parent yet, so its frame is the frame of the eye. */
  constructor(root: Object3D) {
    this.root = root
    root.updateMatrixWorld(true)
    // Skinned meshes keep the bounds of their rest pose. The arms are always on the picture.
    root.traverse(node => { node.frustumCulled = false })
    this.right = this.limb('R', 1)
    this.left = this.limb('L', -1)
    const { shoulder, elbow } = feel.arms
    this.right.shoulder.set(shoulder[0], shoulder[1], shoulder[2])
    this.right.elbow.set(elbow[0], elbow[1], elbow[2]).normalize()
    this.ramHead = root.getObjectByName('ramhead')
    this.ramVent = root.getObjectByName('ramvent')
    if (this.ramHead) this.ramRest.copy(this.ramHead.position)
    const { left } = this, { left: size, housing } = feel.arms
    left.upper.scale.multiplyScalar(size)
    left.a *= size
    left.b *= size
    left.wrist.multiplyScalar(size)
    root.getObjectByName('ram')?.scale.multiplyScalar(housing)
  }

  private limb(side: 'R' | 'L', sign: number): Limb {
    const find = (name: string) => {
      const node = this.root.getObjectByName(name)
      if (!node) throw new Error(`The arms have no ${name}`)
      return node
    }
    const upper = find('upperarm' + side), fore = find('forearm' + side), hand = find('hand' + side), grip = find('grip_' + side.toLowerCase())
    // Shoulders stand where the picture wants them. The bones above never move, so moving the first one is enough.
    const parent = upper.parent!, above = parent.getWorldQuaternion(new Quaternion())
    const turned = grip.quaternion.clone().invert()
    return {
      sign, upper, fore, hand, twist: this.root.getObjectByName('foretwist' + side), a: fore.position.length(), b: hand.position.length(), shoulder: new Vector3(),
      held: turned, wrist: grip.position.clone().applyQuaternion(turned).negate(), into: parent.matrixWorld.clone().invert(), above: above.invert(), elbow: new Vector3(),
      fingers: ['index1', 'index2', 'middle1', 'middle2', 'ring1', 'ring2', 'thumb1', 'thumb2'].map((name, i) => { const node = find(name + side); return { node, rest: node.quaternion.clone(), index: i >> 1, joint: i & 1 } }),
    }
  }

  /** Lets the left arm come from another place: between two ways to hold it. */
  leftFrom(a: From, b: From, t: number): void {
    const { shoulder, elbow } = this.left
    shoulder.set(...mix(a.shoulder, b.shoulder, t))
    elbow.set(...mix(a.elbow, b.elbow, t)).normalize()
  }

  /** `at` and `turn` are the grips in the frame of the eye. `pull` is how far the right hand has closed on the trigger, 0 to 1. */
  update(rightAt: Vector3, rightTurn: Quaternion, leftAt: Vector3, leftTurn: Quaternion, curlLeft: Curl, curlTo: Curl, blend: number, ram: number, pull: number): void {
    this.reach(this.right, rightAt, rightTurn)
    this.reach(this.left, leftAt, leftTurn)
    this.curl(this.right, feel.arms.curlRight, feel.arms.curlRight, 0)
    this.squeeze(pull)
    this.curl(this.left, curlLeft, curlTo, blend)
    // The head of the gauntlet runs out along the arm and its vents open.
    if (this.ramHead) this.ramHead.position.set(this.ramRest.x, this.ramRest.y - 0.085 * ram, this.ramRest.z)
    if (this.ramVent) this.ramVent.quaternion.setFromAxisAngle(axis.set(0, 0, -1), 40 * deg * ram)
  }

  private reach(limb: Limb, at: Vector3, turn: Quaternion): void {
    const { a, b } = limb
    wrist.copy(limb.wrist).applyQuaternion(turn).add(at)
    hand.copy(turn).multiply(limb.held)
    from.copy(limb.shoulder)
    u.subVectors(wrist, from)
    let far = u.length()
    const most = (a + b) * 0.995
    // A shoulder gives a little when the arm is too short.
    if (far > most) { from.addScaledVector(u, (far - most) / far); far = most }
    u.subVectors(wrist, from).divideScalar(far)
    const along = (a * a - b * b + far * far) / (2 * far), out = Math.sqrt(Math.max(0, a * a - along * along))
    x.copy(limb.elbow).addScaledVector(u, -limb.elbow.dot(u)).normalize()
    elbow.copy(from).addScaledVector(u, along).addScaledVector(x, out)

    // Bones point along -Y and bend about X, towards their front, which is -Z.
    u.subVectors(elbow, from).normalize()
    f.subVectors(wrist, elbow).normalize()
    y.copy(u).negate()
    z.copy(f).addScaledVector(u, -f.dot(u)).normalize().negate()
    x.crossVectors(y, z)
    upper.setFromRotationMatrix(m.makeBasis(x, y, z))
    y.copy(f).negate()
    z.crossVectors(x, y)
    fore.setFromRotationMatrix(m.makeBasis(x, y, z))

    limb.upper.position.copy(from).applyMatrix4(limb.into)
    limb.upper.quaternion.copy(limb.above).multiply(upper)
    limb.fore.quaternion.copy(upper.invert()).multiply(fore)
    limb.hand.quaternion.copy(q.copy(fore).invert()).multiply(hand)
    if (limb.twist) {
      // Half of the turn of the wrist happens on the way there.
      const h = limb.hand.quaternion, angle = 2 * Math.atan2(h.y, h.w)
      limb.twist.quaternion.setFromAxisAngle(axis.set(0, 1, 0), (angle - Math.round(angle / (2 * Math.PI)) * 2 * Math.PI) * 0.55)
    }
  }

  /** The two fingers of the right hand that work the tool. The index finger lies along it and bends at its middle knuckle, the thumb closes around the handle. */
  private squeeze(pull: number): void {
    const { trigger: { rest, pulled }, thumb } = feel.arms
    for (const { node, rest: open, index, joint } of this.right.fingers) {
      if (index === 0) node.quaternion.copy(open).multiply(q.setFromAxisAngle(axis.set(0, 0, 1), -(rest[joint]! + (pulled[joint]! - rest[joint]!) * pull) * deg))
      else if (index === 3) {
        node.quaternion.copy(open).multiply(q.setFromAxisAngle(axis.set(0, 0, 1), -(joint ? thumb.second + thumb.firm * pull : thumb.first) * deg))
        if (!joint) node.quaternion.multiply(q.setFromAxisAngle(axis.set(1, 0, 0), thumb.out * deg))
      }
    }
  }

  private curl({ fingers, sign }: Limb, a: Curl, b: Curl, t: number): void {
    for (const { node, rest, index, joint } of fingers) {
      const k = a[index]! + (b[index]! - a[index]!) * t
      const bend = index < 3 ? joint ? 96 * k - 6 : 72 * k : joint ? 46 * k : 34 * k
      node.quaternion.copy(rest).multiply(q.setFromAxisAngle(axis.set(0, 0, 1), -bend * sign * deg))
      // The thumb closes last: the fifth value folds it over the fingers.
      if (index === 3) node.quaternion.multiply(q.setFromAxisAngle(axis.set(1, 0, 0), ((joint ? 0 : 10 * k) - 42 * ((a[4] ?? 0) + ((b[4] ?? 0) - (a[4] ?? 0)) * t)) * deg))
    }
  }
}
