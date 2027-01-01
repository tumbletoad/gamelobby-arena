// Spares whatever stands still most of the work that three.js does for every draw in every picture. A material made of nodes may change at any time, so
// three.js works out, compares and writes all numbers of each draw again. Here a draw is looked at first: its place, its shape and what its program reads
// from its material. Where nothing of that is new, the card still holds the right numbers.
import { EventNode, Matrix4, RenderObjectRefreshType } from 'three/webgpu'
import { modelNormalMatrix, sharedUniformGroup, textureMatrix } from 'three/tsl'
import { lively, motion, previousModel, stays } from '../frame/motion.ts'

/** Numbers that are the same for every object of a material. They are compared and uploaded once per material. */
const once = sharedUniformGroup('look', 0.5, 'render')

/** Counts up when something was replaced that the shaders read, for example a shadow map. */
let version = 0
export const steady = {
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

/** Pictures after which the smoothing over time no longer counts a thing as moving, see `lively`. Up to there it is written, and once more after that. */
const SETTLES = 2

/** What was last written for one draw. */
interface Known {
  readonly at: Matrix4
  /** Version of the places of its copies. */
  copies: number
  /** What the program read from the material, in the order of `reads`. */
  readonly values: unknown[]
  /** Versions of its corners, and how often they were replaced or given back. */
  shape: number; replaced: number; disposed: number
  /** Where three.js holds the textures of the draw. */
  readonly held: { texture: unknown }[]
  version: number; change: number
  /** The last picture that showed it, and the last one that writes it because of its place. */
  frame: number; until: number
}

/** What a program takes from outside. `null` where it reads something that nobody here can watch. */
interface Program {
  /** Reads a property of the material or of the object. */
  readonly reads: ((part: any) => any)[]
  /** Textures that belong to no material, such as shadow maps and probes. */
  readonly textures: { node: any; value: any; version: number; width: number }[]
  /** Knows where the object stood in the last picture. */
  readonly follows: boolean
}

/** Lets an observer of three.js answer for draws of which nothing has changed. One observer serves all draws of a program. */
export function watch(observer: any): any {
  const ask = observer.needsRefresh as (part: any, frame: any) => number, known = new WeakMap<object, Known>()
  let program: Program | null | undefined, change = 0
  observer.needsRefresh = function (part: any, picture: any): number {
    const { object } = part, { renderId } = picture
    if (program === undefined) program = study(part.getNodeBuilderState(), object.isInstancedMesh)
    if (!program || object.isSkinnedMesh || object.isBatchedMesh || object.morphTargetInfluences) return ask.call(this, part, picture)
    const first = this.renderId !== renderId
    this.renderId = renderId
    if (first && replaced(program.textures)) change++
    let own = known.get(part)
    if (!own) known.set(part, own = { at: new Matrix4(), copies: -1, values: [], held: sampled(part.getBindings()), shape: -1, replaced: -1, disposed: -1, version: -1, change: -1, frame: -9, until: 0 })
    const { frame } = motion, copies = object.instanceMatrix?.version ?? 0
    // What was out of sight counts as new for the smoothing over time.
    if (frame - own.frame > 1 || copies !== own.copies || !own.at.equals(object.matrixWorld)) {
      own.at.copy(object.matrixWorld)
      own.copies = copies
      own.until = frame + SETTLES
    }
    own.frame = frame
    // While it moves nothing else is compared, so the first picture after that has to count as new.
    if (frame <= own.until) { own.version = -1; return RenderObjectRefreshType.FULL }
    let same = own.version === version && own.change === change
    if (!sameShape(part, own)) same = false
    if (!sameValues(program.reads, part, own.values)) same = false
    if (dropped(own.held)) same = false
    own.version = version
    own.change = change
    if (!same) return RenderObjectRefreshType.FULL
    if (program.follows) stays(object)
    return first ? RenderObjectRefreshType.SHARED : RenderObjectRefreshType.NONE
  }
  return observer
}

function replaced(textures: Program['textures']): boolean {
  let any = false
  for (const known of textures) {
    const { value } = known.node, version = value?.version ?? -1, width = value?.image?.width ?? 0
    if (value === known.value && version === known.version && width === known.width) continue
    known.value = value
    known.version = version
    known.width = width
    any = true
  }
  return any
}

/** Versions only grow, so their sum tells whether one of them did. three.js itself notices when a shape or one of its parts is another. */
function sameShape(part: any, own: Known): boolean {
  let shape = part.geometry.index?.version ?? 0
  for (const attribute of part.getAttributes()) shape += (attribute.data ?? attribute).version
  const replaced = part.geometryVersion, disposed = part._geometries.attributes.disposeVersion
  if (shape === own.shape && replaced === own.replaced && disposed === own.disposed) return true
  own.shape = shape
  own.replaced = replaced
  own.disposed = disposed
  return false
}

/** three.js lets go of a texture that is disposed. If the texture is used again, it has the same version as before. */
function dropped(held: Known['held']): boolean {
  for (const binding of held) if (!binding.texture) return true
  return false
}
const sampled = (groups: any[]): any[] => groups.flatMap(group => group.bindings).filter(binding => binding.isSampledTexture)

function sameValues(reads: Program['reads'], part: any, values: unknown[]): boolean {
  let same = true
  for (let i = 0; i < reads.length; i++) {
    const value = reads[i]!(part), last = values[i] as any
    if (value?.isTexture) {
      if (last?.texture === value && last.version === value.version && last.width === (value.image?.width ?? 0)) continue
      values[i] = { texture: value, version: value.version, width: value.image?.width ?? 0 }
    } else if (typeof value === 'object' && value) {
      // Colours, places and matrices are changed where they are, so a copy is kept.
      if (last?.equals?.(value)) continue
      values[i] = value.clone()
    } else if (last === value && i in values) continue
    else values[i] = value
    same = false
  }
  return same
}

/** Finds out what the numbers and textures of a program depend on. */
function study(state: any, many: boolean): Program | null {
  type Read = (part: any) => any
  const place = new Set<any>([modelNormalMatrix, lively, previousModel]), read = new Map<any, Read>()
  // After a draw of many copies at once three.js notes where they stood. As long as they stay there it need not.
  const notes = (node: any): boolean => many && node instanceof EventNode && (node as any).eventType === EventNode.AFTER_OBJECT
  if (state.updateBeforeNodes.some((node: any) => node.updateBeforeType === 'object')) return null
  if (state.updateAfterNodes.some((node: any) => node.updateAfterType === 'object' && !notes(node))) return null
  // A texture that is supplied anew for each thing or picture is known only after that. Any of the nodes that read it can do that.
  if ([...state.updateNodes, ...state.updateBeforeNodes].some((node: any) => node.isTextureNode)) return null
  for (const node of state.updateNodes) {
    if (node.scope === 'worldMatrix') place.add(node.uniformNode)
    else if (node.property && node.node) {
      const value: Read = part => node.getValueFromReference(node.isMaterialReferenceNode ? node.material ?? part.material : node.object ?? part.object)
      read.set(node.node, value)
      if (node.node.isTextureNode) read.set(textureMatrix(node.node), part => matrixOf(value(part)))
    }
  }
  const reads = new Set<Read>(), textures = new Set<any>()
  for (const binding of sampled(state.bindings)) {
    let node = binding.textureNode
    while (node.referenceNode) node = node.referenceNode
    if (read.has(node)) reads.add(read.get(node)!)
    else { textures.add(node); read.set(textureMatrix(node), () => matrixOf(node.value)) }
  }
  for (const binding of state.bindings.flatMap((group: any) => group.bindings)) {
    // Numbers for all are written once per picture anyway.
    if (binding.isSampledTexture || binding.isSampler || binding.groupNode?.shared) continue
    if (!binding.isNodeUniformsGroup) return null
    for (const { nodeUniform: { node } } of binding.uniforms) {
      if (place.has(node)) continue
      if (read.has(node)) reads.add(read.get(node)!)
      else if (node.updateType === 'none') reads.add(() => node.value)
      else return null
    }
  }
  return {
    reads: [...reads], textures: [...textures].map(node => ({ node, value: null, version: -1, width: 0 })),
    follows: state.updateNodes.some((node: any) => node === lively || node === previousModel)
  }
}

function matrixOf(texture: any): any {
  if (texture.matrixAutoUpdate) texture.updateMatrix()
  return texture.matrix
}
