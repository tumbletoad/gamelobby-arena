// A graphics device that draws nothing. It keeps every shader and checks at every draw what a browser would check, and says all of it instead of only the first.
import { restart } from './sums.ts'

const align = (n, a) => Math.ceil(n / a) * a
const split = body => {
  const parts = []
  let depth = 0, from = 0
  for (let i = 0; i <= body.length; i++) {
    if ('<('.includes(body[i])) depth++
    else if ('>)'.includes(body[i])) depth--
    else if (i === body.length || body[i] === ',' && !depth) { parts.push(body.slice(from, i)); from = i + 1 }
  }
  return parts.map(part => part.replace(/@\w+(\([^)]*\))?/g, '').trim()).filter(Boolean)
}

/** Bytes and alignment of the types in a WGSL text. */
function sizes(code) {
  const bodies = new Map([...code.matchAll(/struct\s+(\w+)\s*\{([^}]*)\}/g)].map(m => [m[1], m[2]])), known = new Map()
  const size = type => {
    let m
    if (/^(f32|i32|u32|bool)$/.test(type)) return [4, 4]
    if ((m = /^vec([234])/.exec(type))) return [m[1] * 4, m[1] === '2' ? 8 : 16]
    if ((m = /^mat([234])x([234])/.exec(type))) return [m[1] * (m[2] === '2' ? 8 : 16), m[2] === '2' ? 8 : 16]
    if ((m = /^array\s*<\s*(.+?)\s*(?:,\s*(\d+)u?\s*)?>$/.exec(type))) { const [s, a] = size(m[1]); return [align(s, a) * (m[2] ?? 1), a] }
    if (!bodies.has(type)) throw new Error('No size for the type ' + type)
    if (!known.has(type)) {
      let at = 0, most = 1
      for (const line of split(bodies.get(type))) { const [s, a] = size(line.slice(line.indexOf(':') + 1).trim()); at = align(at, a) + s; most = Math.max(most, a) }
      known.set(type, [align(at, most), most])
    }
    return known.get(type)
  }
  return size
}
/** What a shader expects at each binding. */
function wishes(code) {
  const size = sizes(code)
  return [...code.matchAll(/@binding\(\s*(\d+)\s*\)\s*@group\(\s*(\d+)\s*\)\s*var\s*(?:<([^>]*)>)?\s*(\w+)\s*:\s*([^;]+);/g)].map(([, binding, group, space, name, type]) => ({
    binding: +binding, group: +group, name, type: type.trim(), bytes: space ? size(type.trim())[0] : 0,
    kind: space ? 'buffer' : type.startsWith('sampler') ? 'sampler' : type.startsWith('texture_storage') ? 'storageTexture' : 'texture',
    view: /_3d/.test(type) ? '3d' : /_cube_array/.test(type) ? 'cube-array' : /_cube/.test(type) ? 'cube' : /_2d_array/.test(type) ? '2d-array' : '2d',
    samples: /depth/.test(type) ? ['depth'] : /<\s*u32/.test(type) ? ['uint'] : /<\s*i32/.test(type) ? ['sint'] : ['float', 'unfilterable-float'],
  }))
}
const samplesOf = format => format.startsWith('depth') ? ['depth', 'unfilterable-float'] : format.endsWith('uint') ? ['uint'] : format.endsWith('sint') ? ['sint'] : ['float', 'unfilterable-float']
const bytesOf = format => { const [, , bits, n] = /^(\D+)(\d+)(?:x(\d))?/.exec(format); return bits / 8 * (n ?? 1) }

/** `plant` puts in one error of a kind, to see that it is found: `size`, `kind`, `destroyed`, `query` or `sum`. */
export function createDevice(plant) {
  const log = { modules: new Set(), pipelines: [], problems: new Map(), draws: 0, groups: 0 }
  const problem = text => log.problems.set(text, (log.problems.get(text) ?? 0) + 1)
  const spoil = code => plant === 'size' ? code.replace(/(array<\s*vec4<f32>\s*,\s*)24\b/, '$148') : plant === 'kind' ? code.replace('texture_3d<f32>', 'texture_2d<f32>') : plant === 'sum' ? restart(code) : code

  class Thing {
    gone = false
    constructor(kind, { label = '' } = {}) { this.kind = kind; this.label = label }
    destroy() { this.gone = true }
  }
  class Buffer extends Thing {
    constructor(d) {
      super('buffer', d)
      Object.assign(this, { size: d.size, usage: d.usage, mapState: d.mappedAtCreation ? 'mapped' : 'unmapped' })
      // Only the numbers of the corners are read again.
      if (d.usage & 16) this.content = new ArrayBuffer(align(d.size, 4))
    }
    getMappedRange(at = 0, size = this.size - at) { return this.content && !at ? this.content : new ArrayBuffer(size) }
    unmap() { this.mapState = 'unmapped' }
    async mapAsync() { if (this.gone) problem(`the buffer "${this.label}" is read after its end`); this.mapState = 'mapped' }
  }
  class Texture extends Thing {
    constructor(d) {
      super('texture', d)
      const [width, height = 1, depthOrArrayLayers = 1] = Array.isArray(d.size) ? d.size : [d.size.width, d.size.height, d.size.depthOrArrayLayers]
      Object.assign(this, { width, height, depthOrArrayLayers, format: d.format, usage: d.usage, dimension: d.dimension ?? '2d', mipLevelCount: d.mipLevelCount ?? 1, sampleCount: d.sampleCount ?? 1 })
    }
    createView(d = {}) {
      const { dimension, depthOrArrayLayers, mipLevelCount } = this, level = d.baseMipLevel ?? 0
      return Object.assign(new Thing('view', d), {
        texture: this, dimension: d.dimension ?? (dimension === '2d' && depthOrArrayLayers > 1 ? '2d-array' : dimension), level, levels: d.mipLevelCount ?? mipLevelCount - level, format: d.format ?? this.format,
        layer: d.baseArrayLayer ?? 0, layers: d.arrayLayerCount ?? depthOrArrayLayers,
      })
    }
  }
  // three.js fills its descriptions again for the next thing, so everything is copied.
  class Layout extends Thing {
    constructor(d) { super('layout', d); this.entries = [...d.entries].map(e => ({ ...e })).sort((a, b) => a.binding - b.binding); this.key = JSON.stringify(this.entries) }
  }
  class Group extends Thing {
    constructor(d) {
      super('group', d)
      log.groups++
      this.layout = d.layout
      this.entries = [...d.entries].map(({ binding, resource: r }) => ({ binding, resource: r?.buffer ? { buffer: r.buffer, offset: r.offset ?? 0, size: r.size ?? r.buffer.size - (r.offset ?? 0) } : r }))
      if (d.layout.free) return
      if (this.entries.length !== d.layout.entries.length) problem(`the group "${d.label}" has ${this.entries.length} entries and its layout ${d.layout.entries.length}`)
      for (const want of d.layout.entries) {
        const r = this.entries.find(e => e.binding === want.binding)?.resource, wrong = why => problem(`the group "${d.label}" at ${want.binding}: ${why}`)
        if (!r) wrong('nothing')
        else if (want.buffer) {
          if (!r.buffer) wrong('no buffer')
          else if (r.offset + r.size > r.buffer.size) wrong('reaches past the end of the buffer')
          else if (r.offset % 256) wrong('does not begin at a multiple of 256')
        } else if (want.texture) {
          const { sampleType = 'float', viewDimension = '2d', multisampled = false } = want.texture
          if (r.kind !== 'view') wrong('no texture')
          else if (!samplesOf(r.format).includes(sampleType)) wrong(`${r.format} for ${sampleType}`)
          else if (r.dimension !== viewDimension) wrong(`${r.dimension} for ${viewDimension}`)
          else if (r.texture.sampleCount > 1 !== multisampled) wrong('number of samples')
          else if (r.level + r.levels > r.texture.mipLevelCount) wrong('levels that the texture does not have')
        } else if (want.sampler && (r.kind !== 'sampler' || r.compares !== (want.sampler.type === 'comparison'))) wrong(r.kind !== 'sampler' ? 'no sampler' : 'the other kind of sampler')
      }
    }
  }
  class Pipeline extends Thing {
    constructor(d) {
      super('pipeline', d)
      this.layouts = d.layout === 'auto' ? null : d.layout.layouts
      this.buffers = [...d.vertex?.buffers ?? []].map(b => b && { arrayStride: b.arrayStride, stepMode: b.stepMode ?? 'vertex', last: Math.max(0, ...[...b.attributes].map(a => a.offset + bytesOf(a.format))) })
      this.formats = d.fragment ? [...d.fragment.targets].map(t => t?.format ?? null) : []
      this.depth = d.depthStencil?.format ?? null
      this.samples = d.multisample?.count ?? 1
      this.stages = ['vertex', 'fragment', 'compute'].filter(stage => d[stage]).map(stage => ({ stage, code: d[stage].module.code }))
      this.wants = ['vertex', 'fragment', 'compute'].flatMap(stage => d[stage] ? d[stage].module.wants ??= wishes(d[stage].module.code) : [])
      for (const want of this.layouts ? this.wants : []) {
        const have = this.layouts[want.group]?.entries.find(e => e.binding === want.binding), wrong = why => problem(`the pipeline "${d.label}": ${want.name} is ${want.type} and its layout ${why}`)
        if (!have?.[want.kind]) wrong('something else')
        else if (want.kind === 'texture' && ((have.texture.viewDimension ?? '2d') !== want.view || !want.samples.includes(have.texture.sampleType ?? 'float'))) wrong(JSON.stringify(have.texture))
        else if (want.kind === 'sampler' && (have.sampler.type === 'comparison') !== (want.type === 'sampler_comparison')) wrong('the other kind of sampler')
      }
      log.pipelines.push(this)
    }
    getBindGroupLayout() { return this.auto ??= Object.assign(new Layout({ entries: [] }), { free: true }) }
  }
  class Pass {
    groups = []
    vertex = []
    constructor(kind, d) {
      this.kind = kind
      const parts = d ? [...[...d.colorAttachments ?? []].flatMap(a => a ? [a.view, a.resolveTarget] : []), d.depthStencilAttachment?.view].filter(Boolean).map(v => v.kind === 'view' ? v : v.createView()) : []
      this.targets = parts
      if (d?.colorAttachments) {
        this.formats = [...d.colorAttachments].map(a => a ? a.view.format : null)
        this.depth = d.depthStencilAttachment?.view.format ?? null
      }
      const large = parts.map(v => [Math.max(1, v.texture.width >> v.level), Math.max(1, v.texture.height >> v.level)])
      this.size = large[0]
      for (const [i, { texture }] of parts.entries()) {
        if (texture.gone) problem(`the target "${texture.label}" is drawn to after its end`)
        if (large[i].join() !== this.size.join()) problem(`the target "${texture.label}" is ${large[i].join(' x ')} beside one of ${this.size.join(' x ')}`)
      }
      const times = d?.timestampWrites
      if (times?.querySet) {
        if (times.querySet.gone) problem('time is written after the end of its list')
        for (const at of [times.beginningOfPassWriteIndex, times.endOfPassWriteIndex]) if (at >= times.querySet.count) problem(`time is written at ${at} of ${times.querySet.count}`)
      }
    }
    setPipeline(pipeline) { this.pipeline = pipeline }
    setBindGroup(i, group) { this.groups[i] = group }
    setVertexBuffer(i, buffer, at = 0, size = buffer.size - at) { this.vertex[i] = { buffer, size } }
    setIndexBuffer(buffer, format, at = 0, size = buffer.size - at) { this.index = { buffer, at, size, wide: format === 'uint32' } }
    setViewport(x, y, width, height) { if (this.size && (x < 0 || y < 0 || x + width > this.size[0] || y + height > this.size[1])) problem(`a window of ${x} ${y} ${width} ${height} in a target of ${this.size.join(' x ')}`) }
    setScissorRect(x, y, width, height) { this.setViewport(x, y, width, height) }
    setStencilReference() {} setBlendConstant() {} beginOcclusionQuery() {} endOcclusionQuery() {} pushDebugGroup() {} popDebugGroup() {} insertDebugMarker() {} end() {}
    executeBundles() {}
    finish() { return this }
    dispatchWorkgroups() { this.check() }
    check() {
      log.draws++
      const { pipeline: p } = this, wrong = why => problem(`a draw with "${p.label}": ${why}`)
      if (this.formats && p.formats.length && p.formats.some((format, i) => format !== null && format !== (this.formats[i] ?? null))) wrong(`colours ${p.formats} on ${this.formats}`)
      if (this.formats && p.depth !== this.depth) wrong(`depth ${p.depth} on ${this.depth}`)
      if (!p.layouts) return
      if (plant === 'destroyed' && log.draws === 20000) for (const { resource } of this.groups[0]?.entries ?? []) resource?.buffer?.destroy()
      for (const [i, want] of p.layouts.entries()) {
        const group = this.groups[i]
        if (!group) { wrong('no group ' + i); continue }
        if (group.layout !== want && group.layout.key !== want.key) wrong(`the group ${i} has another layout`)
        for (const { resource: r } of group.entries) {
          const thing = r?.buffer ?? r?.texture
          if (thing?.gone) wrong(`the ${thing.kind} "${thing.label}" is used after its end`)
          if (r?.texture && this.targets.some(t => t.texture === r.texture && t.level < r.level + r.levels && r.level < t.level + t.levels && t.layer < r.layer + r.layers && r.layer < t.layer + t.layers)) wrong(`the texture "${thing.label}" is read and drawn to at once`)
        }
      }
      for (const { group, binding, bytes, name } of p.wants) if (bytes) {
        const size = this.groups[group]?.entries.find(e => e.binding === binding)?.resource.size
        if (size < bytes) wrong(`${name} wants ${bytes} bytes and gets ${size}`)
      }
    }
    room(corners, copies) {
      for (const [i, want] of this.pipeline.buffers.entries()) {
        if (!want) continue
        const have = this.vertex[i], n = want.stepMode === 'instance' ? copies : corners, wrong = why => problem(`a draw with "${this.pipeline.label}": the corners ${i} ${why}`)
        if (!have) wrong('are missing')
        else if (have.buffer.gone) wrong('are used after their end')
        else if (n > 0 && (n - 1) * want.arrayStride + want.last > have.size) wrong(`have ${have.size} bytes for ${n} of ${want.arrayStride}`)
      }
    }
    draw(count, copies = 1, first = 0, firstCopy = 0) { this.check(); this.room(first + count, firstCopy + copies) }
    drawIndexed(count, copies = 1, first = 0, base = 0, firstCopy = 0) {
      this.check()
      const { index } = this, wrong = why => problem(`a draw with "${this.pipeline.label}": the index ${why}`)
      if (!index) return wrong('is missing')
      if (index.buffer.gone) wrong('is used after its end')
      if ((first + count) * (index.wide ? 4 : 2) > index.size) return wrong(`has ${index.size} bytes for ${first + count}`)
      const seen = index.buffer.most ??= new Map(), key = `${index.at} ${first} ${count}`
      let most = seen.get(key)
      if (most === undefined) {
        const list = new (index.wide ? Uint32Array : Uint16Array)(index.buffer.content, index.at)
        most = -1
        for (let i = first; i < first + count; i++) most = Math.max(most, list[i])
        seen.set(key, most)
      }
      this.room(base + most + 1, firstCopy + copies)
    }
    drawIndirect() { this.check() }
    drawIndexedIndirect() { this.check() }
  }
  class Encoder {
    beginRenderPass(d) { return new Pass('render', d) }
    beginComputePass(d) { return new Pass('compute', d) }
    copyTextureToTexture(from, to, size) {
      const [width, height = 1] = Array.isArray(size) ? size : [size.width, size.height]
      for (const { texture, origin, mipLevel = 0 } of [from, to]) {
        const [x = 0, y = 0] = Array.isArray(origin) ? origin : [origin?.x, origin?.y]
        if (texture.gone) problem(`the texture "${texture.label}" is copied after its end`)
        if (x + width > Math.max(1, texture.width >> mipLevel) || y + height > Math.max(1, texture.height >> mipLevel)) problem(`a copy of ${width} x ${height} leaves the texture "${texture.label}"`)
      }
      if (from.texture.format !== to.texture.format) problem(`a copy from ${from.texture.format} to ${to.texture.format}`)
    }
    resolveQuerySet(list, first, count, buffer, at) {
      if (list.gone || buffer.gone) problem('time is read after the end of its list')
      if (first + count > list.count || at + count * 8 > buffer.size) problem(`time is read from ${first} to ${first + count} of ${list.count}`)
    }
    copyBufferToBuffer(from, at, to, there, size) { if (from.gone || to.gone || at + size > from.size || there + size > to.size) problem(`a copy of ${size} bytes from "${from.label}" to "${to.label}"`) }
    copyTextureToBuffer() {} copyBufferToTexture() {} clearBuffer() {} pushDebugGroup() {} popDebugGroup() {} insertDebugMarker() {}
    finish() { return {} }
  }

  const limits = {
    maxTextureDimension1D: 16384, maxTextureDimension2D: 16384, maxTextureDimension3D: 2048, maxTextureArrayLayers: 2048, maxBindGroups: 4, maxBindingsPerBindGroup: 1000,
    maxDynamicUniformBuffersPerPipelineLayout: 10, maxDynamicStorageBuffersPerPipelineLayout: 8, maxSampledTexturesPerShaderStage: 16, maxSamplersPerShaderStage: 16, maxStorageBuffersPerShaderStage: 10,
    maxStorageTexturesPerShaderStage: 8, maxUniformBuffersPerShaderStage: 12, maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728, minUniformBufferOffsetAlignment: 256,
    minStorageBufferOffsetAlignment: 256, maxVertexBuffers: 8, maxBufferSize: 268435456, maxVertexAttributes: 30, maxVertexBufferArrayStride: 2048, maxInterStageShaderVariables: 28, maxColorAttachments: 8,
    maxColorAttachmentBytesPerSample: 128, maxComputeWorkgroupStorageSize: 32768, maxComputeInvocationsPerWorkgroup: 1024, maxComputeWorkgroupSizeX: 1024, maxComputeWorkgroupSizeY: 1024, maxComputeWorkgroupSizeZ: 64,
    maxComputeWorkgroupsPerDimension: 65535,
  }
  const features = new Set([
    'core-features-and-limits', 'texture-compression-bc', 'float32-filterable', 'depth32float-stencil8', 'rg11b10ufloat-renderable', 'bgra8unorm-storage', 'float32-blendable', 'depth-clip-control',
    'indirect-first-instance', 'clip-distances', 'dual-source-blending', 'timestamp-query',
  ])
  const pipeline = d => new Pipeline(d)
  const device = {
    limits, features, label: '', lost: new Promise(() => {}), addEventListener() {}, removeEventListener() {}, destroy() {}, pushErrorScope() {}, async popErrorScope() { return null },
    queue: {
      submit() {}, writeTexture() {}, copyExternalImageToTexture() {}, async onSubmittedWorkDone() {},
      writeBuffer(buffer, at, data, from = 0, size) {
        const unit = data.BYTES_PER_ELEMENT ?? 1, bytes = (size ?? (data.length ?? data.byteLength) - from) * unit
        if (buffer.gone) problem(`the buffer "${buffer.label}" is written to after its end`)
        if (at + bytes > buffer.size) return problem(`${at + bytes} bytes are written to the buffer "${buffer.label}" of ${buffer.size}`)
        if (!buffer.content) return
        buffer.most = undefined
        new Uint8Array(buffer.content, at, bytes).set(new Uint8Array(data.buffer ?? data, (data.byteOffset ?? 0) + from * unit, bytes))
      },
    },
    createBuffer: d => new Buffer(d), createTexture: d => new Texture(d), createSampler: d => Object.assign(new Thing('sampler', d), { compares: d?.compare !== undefined }),
    createBindGroupLayout: d => new Layout(d), createPipelineLayout: d => Object.assign(new Thing('layouts', d), { layouts: [...d.bindGroupLayouts] }), createBindGroup: d => new Group(d),
    createShaderModule(d) { const code = spoil(d.code); log.modules.add(code); return Object.assign(new Thing('shader', d), { code, getCompilationInfo: async () => ({ messages: [] }) }) },
    createRenderPipeline: pipeline, createComputePipeline: pipeline, createRenderPipelineAsync: async d => pipeline(d), createComputePipelineAsync: async d => pipeline(d),
    createCommandEncoder: () => new Encoder(), createRenderBundleEncoder: () => new Pass('bundle'), createQuerySet: d => Object.assign(new Thing('queries', d), { count: plant === 'query' ? 8 : d.count }),
  }
  const gpu = {
    requestAdapter: async () => ({ features, limits, info: { vendor: 'nvidia', architecture: '', device: '', description: '' }, requestDevice: async () => device }),
    getPreferredCanvasFormat: () => 'bgra8unorm', wgslLanguageFeatures: new Set(),
  }
  const context = canvas => {
    let picture = null
    return { canvas, configure() {}, unconfigure() {}, getCurrentTexture() { if (picture?.width !== canvas.width || picture.height !== canvas.height) picture = new Texture({ label: 'canvas', size: [canvas.width, canvas.height], format: 'bgra8unorm', usage: 16 }); return picture } }
  }
  return { log, gpu, context, Pass, Encoder }
}
