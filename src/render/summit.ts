import * as T from 'three'
import { Batch, steel, white, yellow } from './geometry.ts'

export function summit(scene: T.Scene) {
  const sun = new T.DirectionalLight('#fff0d6', 2.52)
  sun.position.set(-32, 53, 21)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 18, far: 115 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.normalBias = .032
  sun.shadow.bias = -.00012
  scene.add(sun, new T.HemisphereLight('#d5ecff', '#f2d5be', 1.72))
  scene.fog = new T.FogExp2('#cce8f4', .0062)

  const sky = new T.Mesh(new T.SphereGeometry(325, 32, 24), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: { sun: { value: sun.position.clone().normalize() } },
    vertexShader: `
      varying vec3 ray;
      void main(){
        ray = position - cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 ray;
      uniform vec3 sun;
      void main(){
        vec3 n = normalize(ray);
        float s = max(dot(n,sun),0.);
        vec3 sky = mix(vec3(.79,.94,.98),vec3(.055,.34,.7),smoothstep(.05,.82,n.y));
        sky += vec3(1.,.86,.58) * (.28*pow(s,8.)+.7*pow(s,85.)+2.*smoothstep(.9992,.9994,s));
        gl_FragColor = vec4(sky,1.);
        #include <colorspace_fragment>
      }`
  }))
  sky.renderOrder = 2
  scene.add(sky)

  // Two overlapping folded ridges. Each level steps back toward the snow line.
  let seed = 716
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const peaks = new Batch()
  for (const radius of [160, 96]) {
    const n = 160
    const points = []
    const snow = radius > 100
    for (let i = 0; i < n; i++) {
      const a = i * Math.PI * 2 / n
      const top = radius * (.31 + .12 * Math.sin(a * 7) + .07 * Math.sin(a * 17) + .105 * rand() + (snow ? .17 : 0))
      const r = radius * (.86 + .25 * rand())
      const seam = radius * (.365 + .08 * rand())
      for (const [h, d] of [[-25, r * .65], [Math.min(seam, top - 2), r * .92], [top, r]]) {
        points.push(d * Math.sin(a), h, d * Math.cos(a))
      }
    }
    for (const j of [0, 1]) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
      const ids = []
      for (let i = 0; i < n; i++) {
        const a = i * 3 + j, b = (i + 1) % n * 3 + j
        ids.push(a, a + 1, b, b, a + 1, b + 1)
      }
      g.setIndex(ids)
      const facets = g.toNonIndexed()
      facets.computeVertexNormals()
      peaks.add(facets, snow ? (j ? '#f4ffff' : '#829eb8') : '#557997', 0, 0, 0)
    }
  }
  const ridges = peaks.mesh()
  ridges.receiveShadow = false
  ridges.renderOrder = 1
  scene.add(ridges)

  const towers = new Batch()
  const rotors: T.Mesh[] = []
  for (const [x, y, z] of [[-23, 19, -49], [1, 14, -65], [30, 22, 44], [-14, 18, 57], [-52, 15, 12], [53, 20, -7]]) {
    const yaw = Math.atan2(-x, -z) + .46
    towers.face(x, y, z, yaw)
    towers.add(new T.CylinderGeometry(.36, 1, y + 12, 12), white, 0, -y / 2 - 6, 0)
    towers.box(white, 0, 0, -.8, 1.7, 1.45, 3, .28)
    towers.box(steel, 0, 0, .62, 1, .95, 1, .2)
    const fan = new Batch()
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3
      fan.add(new T.CylinderGeometry(.08, .47, 8, 5), white, -4 * Math.sin(a), 4 * Math.cos(a), 0, a)
      fan.box(yellow, -7 * Math.sin(a), 7 * Math.cos(a), 0, .38, .65, .38, 0, a)
    }
    fan.add(new T.SphereGeometry(.57, 12, 8), white, 0, 0, .08)
    const rotor = fan.mesh()
    rotor.position.set(x + Math.sin(yaw) * 1.23, y, z + Math.cos(yaw) * 1.23)
    rotor.rotation.set(0, yaw, rand() * 6, 'YXZ')
    rotors.push(rotor)
    scene.add(rotor)
  }
  scene.add(towers.mesh())
  return (dt: number) => {
    for (const rotor of rotors) rotor.rotation.z += .51 * dt
  }
}
