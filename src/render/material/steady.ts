// Spares things that never move most of the work that three.js does for every object in every picture. It compares some twenty numbers and a dozen
// textures of each before it draws, because a material made of nodes may change at any time. Here one look per material and picture is enough.
import { RenderObjectRefreshType, type Object3D } from 'three/webgpu'
import { modelNormalMatrix, sharedUniformGroup } from 'three/tsl'
import { lively, motion, previousModel } from '../frame/motion.ts'
import { isOwn } from './own.ts'

/** Numbers that are the same for every object of a material. They are compared and uploaded once per material. */
const once = sharedUniformGroup('look', 0.5, 'render')

/** Still objects whose place is final. */
const settled = new WeakSet<Object3D>()
/** Counts up when something was replaced that the shaders read, for example a shadow map. */
let version = 0
export const steady = {
  add(object: Object3D): void { settled.add(object) },
  /** Has everything looked at again. */
  renew(): void { version++ }
}

/** Moves the plain numbers below these nodes into the group of the material. Those with an owner that sets them for each object stay where they are. */
export function gatherNumbers(material: object): void {
  const seen = new Set<any>()
  const visit = (node: any): void => {
    if (!node?.isNode || seen.has(node)) return
    seen.add(node)
    const { updateType } = node
    if (updateType === 'object') return
    if (node.isUniformNode && !node.isTextureNode && !node.isStorageBufferNode && node.groupNode?.name === 'object') node.setGroup(once)
    for (const child of node.getChildren()) visit(child)
  }
  for (const value of Object.values(material)) visit(value)
}

/** What was last known of one object in one kind of picture. */
interface Known { version: number; change: number; frame: number; again: number }

/** Lets an observer of three.js answer for settled objects that nothing has changed. */
export function watch(observer: any): any {
  const ask = observer.needsRefresh as (part: any, frame: any) => number, known = new WeakMap<object, Known>()
  let pictures: { node: any; value: any; version: number; width: number }[] | null = null, plain = false, looked = -1, change = 0
  const look = (part: any): void => {
    if (!pictures) {
      const state = part.getNodeBuilderState(), bindings = state.bindings.flatMap((group: any) => group.bindings)
      // Materials that share the shader bring their own pictures, which the observer of three.js knows about or which never change.
      const brought = new Set(state.updateNodes.filter((node: any) => node.updateType === 'object').map((node: any) => node.node ?? node).filter((node: any) => node.isTextureNode).map((node: any) => node.getBase()))
      pictures = [...new Set(bindings.filter((binding: any) => binding.isSampledTexture).map((binding: any) => binding.textureNode))].filter((node: any) => !brought.has(node.getBase())).map(node => ({ node, value: null, version: -1, width: 0 }))
      plain = onlyKnown(state, bindings)
    }
    for (const picture of pictures) {
      const { value } = picture.node, width = value?.image?.width ?? 0
      if (value === picture.value && value?.version === picture.version && width === picture.width) continue
      Object.assign(picture, { value, version: value?.version, width })
      change++
    }
  }
  observer.needsRefresh = function (part: any, frame: any): number {
    const { object } = part, { renderId } = frame
    if (!settled.has(object) || object.isInstancedMesh || object.isSkinnedMesh) return ask.call(this, part, frame)
    if (looked !== renderId) { looked = renderId; look(part) }
    if (!plain) return ask.call(this, part, frame)
    let own = known.get(part)
    if (!own) known.set(part, own = { version: -1, change: -1, frame: -9, again: 0 })
    // What was out of sight counts as new for the smoothing over time, which takes some pictures to settle.
    if (own.version !== version || own.change !== change || motion.frame - own.frame > 1) own.again = 4
    own.version = version
    own.change = change
    own.frame = motion.frame
    if (!this.equals(part, this.getLights(part.lightsNode, renderId), renderId)) own.again = Math.max(own.again, 1)
    const first = this.renderId !== renderId
    this.renderId = renderId
    if (own.again > 0) { own.again--; return RenderObjectRefreshType.FULL }
    return first ? RenderObjectRefreshType.SHARED : RenderObjectRefreshType.NONE
  }
  return observer
}

/** Whether every number that is kept for each object comes from its place or from a property of its material. The observer watches those. */
function onlyKnown(state: any, bindings: any[]): boolean {
  const from = new Set<any>([modelNormalMatrix, lively, previousModel])
  for (const node of state.updateNodes) {
    if (node.updateType !== 'object') continue
    if (isOwn(node)) from.add(node)
    if (node.isUniformNode) { if (!from.has(node) && !state.updateNodes.some((other: any) => other.node === node && other.property)) return false }
    else if (node.scope === 'worldMatrix') from.add(node.uniformNode)
    else if (node.property && node.node) from.add(node.node)
    else return false
  }
  for (const binding of bindings) {
    if (binding.groupNode?.shared || binding.isSampledTexture || binding.isSampler) continue
    if (!binding.isNodeUniformsGroup) return false
    for (const { nodeUniform } of binding.uniforms) if (!from.has(nodeUniform.node)) return false
  }
  return true
}
