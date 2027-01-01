import assert from 'node:assert/strict'
import { test } from 'node:test'
import { restart, restarted } from '../../tools/shaders/sums.ts'

const shader = (before: string, body: string, after: string) => `fn main() {\n\tvar light : vec3<f32>;\n\t${before}\n\tfor ( var i : i32 = 0; i < 3; i ++ ) {\n\t\t${body}\n\t}\n\t${after}\n}`
const zero = 'light = vec3<f32>( 0.0, 0.0, 0.0 );', add = 'light = ( light + vec3<f32>( 0.1, 0.2, 0.3 ) );', use = 'output.color = vec4<f32>( light, 1.0 );'

test('a sum that begins anew in every round is found', () => {
  assert.deepEqual(restarted(shader('', zero + add, use)), ['light'])
  assert.deepEqual(restarted(shader('', `if ( i > 0 ) { ${zero}${add} }`, use)), ['light'])
  assert.deepEqual(restarted(shader('', zero + add, zero + use)), ['light'])
})
test('what a round needs only for itself is no fault', () => {
  assert.deepEqual(restarted(shader(zero, add, use)), [])
  assert.deepEqual(restarted(shader('', zero + add + use, '')), [])
  // The loop inside adds up, and the round around it begins anew by right.
  assert.deepEqual(restarted(shader('', `${zero}\n for ( var j : i32 = 0; j < 2; j ++ ) { ${add} }\n sum = sum + light;`, 'output.color = vec4<f32>( sum, 1.0 );')), [])
})
test('an error can be planted', () => {
  assert.deepEqual(restarted(restart(shader(zero, add, use))), ['light'])
})
