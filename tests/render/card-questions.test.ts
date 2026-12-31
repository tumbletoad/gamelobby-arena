// The stand-in for a card, which tools/shaders.mjs plays its matches on, has to notice every way to ask a card how long it takes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
// @ts-expect-error The tool is plain JavaScript.
import { createDevice } from '../../tools/shaders/device.mjs'

async function card(plant = '') {
  const { log, gpu } = createDevice(plant) as any, device = await (await gpu.requestAdapter()).requestDevice()
  return { device, encoder: device.createCommandEncoder(), said: () => [...log.problems.keys()] as string[] }
}
const target = (device: any) => ({ colorAttachments: [{ view: device.createTexture({ size: [4, 4], format: 'rgba8unorm', usage: 16 }).createView() }] })

test('a picture without a question is no problem', async () => {
  const { device, encoder, said } = await card()
  encoder.beginRenderPass(target(device)); encoder.beginComputePass(); encoder.beginComputePass({ timestampWrites: undefined })
  assert.deepEqual(said(), [])
})
for (const [name, ask] of Object.entries<(device: any, encoder: any) => void>({
  'a render pass': (device, encoder) => encoder.beginRenderPass({ ...target(device), timestampWrites: {} }),
  'a compute pass': (_, encoder) => encoder.beginComputePass({ timestampWrites: {} }),
  'a command': (_, encoder) => encoder.writeTimestamp(),
  'a list': device => device.createQuerySet({ type: 'timestamp', count: 2 }),
  'an answer': (_, encoder) => encoder.resolveQuerySet(),
})) test(`${name} for a time is a problem`, async () => {
  const { device, encoder, said } = await card()
  ask(device, encoder)
  assert.equal(said().length, 1)
})
test('the planted question is one in a pass', async () => {
  const { device, encoder, said } = await card('time')
  encoder.beginRenderPass(target(device))
  assert.deepEqual(said(), ['a render pass asks the card for a time'])
})
