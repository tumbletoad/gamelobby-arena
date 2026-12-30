import * as T from 'three'
import type { Match, Player } from 'gamelobby-sdk'
import { EYE, paint, type Fighter, type Pad } from '../types.ts'
import { map, wallDistance } from '../world/index.ts'
import { Batch, charge, dark, steel, texture, white } from './geometry.ts'

function marker(player: Player, match: Match, color: string) {
  const tex = texture(512, 128, c => {
    c.font = '900 57px Arial'
    const w = Math.min(504, c.measureText(player.name).width + 44)
    c.fillStyle = '#061322d9'
    c.fillRect(256 - w / 2, 4, w, 74)
    c.fillStyle = color
    c.fillRect(256 - w / 2, 4, 7, 74)
    c.textAlign = 'center'
    c.fillStyle = white
    c.fillText(player.name, 256, 61, 456)
    c.fillStyle = color
    const points = match.mode === 'ffa' ? [[222, 86], [256, 101], [290, 86], [256, 126]] :
      player.team === 'red' ? [[229, 125], [256, 84], [283, 125]] : [[235, 84], [277, 84], [277, 126], [235, 126]]
    c.beginPath()
    for (const [x, y] of points) c.lineTo(x, y)
    c.fill()
  })
  return new T.Sprite(new T.SpriteMaterial({ map: tex, depthWrite: false }))
}

export function robot(scene: T.Scene, player: Player, match: Match) {
  const color = paint(player, match)
  const root = new T.Group()
  const torso = new Batch()
  torso.box(dark, 0, .91, 0, .41, .42, .29, .08)
  torso.box(steel, 0, .81, 0, .5, .19, .32, .045)
  torso.box(color, 0, 1.22, 0, .56, .47, .42, .1)
  torso.box(white, 0, 1.34, -.21, .26, .055, .03)
  torso.box(dark, 0, 1.07, .23, .39, .45, .16, .04)
  torso.box(color, 0, 1.14, .32, .23, .27, .055, .02)
  torso.box(white, 0, 1.14, .352, .052, .15, .02)
  const head = new Batch()
  head.box(dark, 0, -.17, 0, .26, .2, .26, .06)
  head.box(color, 0, .032, 0, .49, .42, .46, .115)
  head.box('#101c2a', 0, .025, -.155, .46, .195, .21, .066)
  head.box('#ffe6ab', 0, .032, -.26, .28, .044, .02, .009)
  head.box(white, 0, .231, 0, .073, .028, .29, .014)
  const legs: T.Mesh[] = []
  for (const s of [-1, 1]) {
    head.box(steel, s * .235, .034, 0, .068, .19, .17, .035)
    torso.box(color, s * .345, 1.302, 0, .212, .297, .36, .076)
    torso.box(dark, s * .33, 1.104, -.03, .185, .21, .22, .03)
    torso.box(color, s * .307, 1.129, -.238, .197, .19, .32, .04)
    const limb = new Batch()
    limb.box(dark, 0, -.31, 0, .168, .56, .18, .06)
    limb.box(color, 0, -.16, -.02, .211, .28, .249, .048)
    limb.box(color, 0, -.533, 0, .211, .287, .251, .04)
    limb.box(steel, 0, -.703, -.04, .24, .15, .35, .048)
    limb.box(white, 0, -.505, -.124, .142, .046, .023)
    const leg = limb.mesh()
    leg.position.set(s * .144, .78, 0)
    root.add(leg)
    legs.push(leg)
  }
  const gun = new Batch()
  gun.box(dark, 0, 0, -.25, .18, .205, .57, .038)
  gun.box(steel, 0, 0, -.54, .21, .214, .16, .033)
  gun.box('#cff7ff', 0, 0, -.622, .133, .125, .02)
  const weapon = gun.mesh()
  weapon.position.set(.224, 1.245, -.177)
  const helmet = head.mesh()
  helmet.position.y = 1.605
  const armor = torso.mesh()
  root.add(armor, helmet, weapon)
  const name = marker(player, match, color)
  const shadow = new T.Mesh(new T.PlaneGeometry(1.48, 1.48), new T.MeshBasicMaterial({
    transparent: true, depthWrite: false, map: texture(64, 64, c => {
      const g = c.createRadialGradient(32, 32, 1, 32, 32, 32)
      g.addColorStop(0, '#0e1b31cc')
      g.addColorStop(1, '#0e1b3100')
      c.fillStyle = g
      c.fillRect(0, 0, 64, 64)
    })
  }))
  shadow.rotation.x = -Math.PI / 2
  scene.add(root, name, shadow)
  const sight = new T.Vector3()
  let phase = 0
  return (p: Fighter, camera: T.PerspectiveCamera, dt: number) => {
    root.visible = shadow.visible = p.respawn <= 0 && p.hp > 0
    name.visible = false
    if (!root.visible) return
    const speed = Math.min(1, Math.hypot(p.vx, p.vz) / 8.5)
    phase += dt * speed * 15
    const stride = p.grounded ? Math.sin(phase) * speed * .64 : .43
    root.position.set(p.x, p.y + Math.abs(stride) * .045, p.z)
    root.rotation.y = p.yaw
    helmet.rotation.x = p.pitch * .7
    weapon.rotation.x = p.pitch
    weapon.position.z = -.177 + Math.min(.07, p.cooldown)
    weapon.scale.setScalar(p.weapon === 'rocket' ? 1.31 : 1)
    weapon.scale.z = p.weapon === 'rail' ? 1.42 : weapon.scale.z
    legs[0].rotation.x = stride
    legs[1].rotation.x = -stride
    armor.material.emissive.set(color).multiplyScalar(p.invuln > 0 ? .66 : .18)
    helmet.material.emissive.copy(armor.material.emissive)
    let ground = 0
    for (const b of map.boxes) {
      const top = b.y + b.h / 2
      if (top <= p.y + .01 && Math.abs(p.x - b.x) <= b.w / 2 && Math.abs(p.z - b.z) <= b.d / 2) ground = Math.max(ground, top)
    }
    shadow.position.set(p.x, ground + .027, p.z)
    shadow.material.opacity = .86 / (1 + p.y - ground)
    sight.set(p.x, p.y + EYE, p.z).sub(camera.position)
    const distance = sight.length()
    if (distance < 1 || wallDistance(camera.position, sight.normalize(), distance) < distance) return
    const size = T.MathUtils.clamp(distance * .236, 1.18, 8)
    name.visible = true
    name.position.set(p.x, p.y + 1.97 + size * .125, p.z)
    name.scale.set(size, size * .25, 1)
  }
}

export function dispenser(scene: T.Scene, p: Pad) {
  const base = new Batch()
  base.add(new T.CylinderGeometry(.94, 1, .08, 12), dark, 0, .04, 0)
  base.add(new T.CylinderGeometry(.725, .74, .015, 12), steel, 0, .08, 0)
  const plinth = base.mesh()
  plinth.position.copy(p)
  const glow = new T.MeshBasicMaterial({ color: charge[p.kind] })
  const halo = new T.Mesh(new T.RingGeometry(.76, .876, 32), glow)
  halo.position.y = .095
  halo.rotation.x = -Math.PI / 2
  const icon = new Batch()
  const tone = charge[p.kind]
  if (p.kind === 'rocket') {
    icon.add(new T.CylinderGeometry(.155, .155, .65, 12), tone, 0, 0, 0)
    icon.add(new T.ConeGeometry(.16, .27, 12), white, 0, .456, 0)
    for (const s of [-1, 1]) icon.box(tone, s * .18, -.247, 0, .104, .31, .095, .025, .43 * s)
    icon.add(new T.CylinderGeometry(.166, .166, .088, 12), dark, 0, .19, 0)
  } else if (p.kind === 'rail') {
    icon.box(dark, -.12, 0, 0, .72, .24, .24, .048)
    for (const s of [-1, 1]) icon.box(tone, .16, s * .122, 0, 1, .103, .154, .034)
    icon.box(white, -.21, -.217, 0, .16, .29, .15, .02, -.26)
    icon.box(white, -.18, .203, 0, .23, .081, .13, .025)
  } else {
    for (const s of [-1, 1]) for (const i of [-1, 1])
      icon.box(tone, .165 * i, .154 * s, 0, .162, .52, .138, .047, s * .83)
  }
  const item = icon.mesh()
  item.material.emissive.set(tone).multiplyScalar(.33)
  plinth.add(halo, item)
  scene.add(plinth)
  return (time: number, wait: number) => {
    item.visible = wait <= 0
    glow.color.set(item.visible ? tone : '#465561')
    item.position.y = .985 + Math.sin(time * 2.7) * .09
    item.rotation.y = time * 1.6
  }
}
