import * as T from 'three'
import { map } from '../world/index.ts'
import type { Box } from '../types.ts'
import { Batch, dark, steel, texture, white, yellow } from './geometry.ts'

function apron({ w, d, x, y, z, h }: Box) {
  const scale = 44
  const tex = texture(w * scale, d * scale, ctx => {
    ctx.scale(scale, scale)
    ctx.translate(w / 2, d / 2)
    ctx.fillStyle = '#9aa6ad'
    ctx.fillRect(-w / 2, -d / 2, w, d)
    ctx.lineWidth = .032
    for (let i = -w / 2; i < w / 2; i += 4) for (let j = -d / 2; j < d / 2; j += 4) {
      ctx.fillStyle = 'rgba(255,255,255,' + Math.random() * .065 + ')'
      ctx.fillRect(i, j, 4, 4)
      ctx.strokeStyle = '#747f88'
      ctx.strokeRect(i, j, 4, 4)
      ctx.fillStyle = '#566776'
      for (const a of [.13, 3.8]) for (const b of [.13, 3.8]) ctx.fillRect(i + a, j + b, .07, .07)
    }
    ctx.lineWidth = .085
    ctx.strokeStyle = '#e3e7d9'
    ctx.beginPath()
    ctx.arc(0, 0, 6.65, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([.4, .31])
    ctx.lineWidth = .14
    ctx.strokeStyle = yellow
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(6.65 * side, -d / 2)
      ctx.lineTo(6.65 * side, d / 2)
      ctx.stroke()
    }
    ctx.setLineDash([])
    for (const b of map.boxes) {
      if (b.kind === 'floor') continue
      const l = b.x - x - b.w / 2, t = b.z - z - b.d / 2
      ctx.strokeStyle = b.kind === 'platform' ? '#fff1bb' : '#ccd7d3'
      ctx.lineWidth = .065
      ctx.strokeRect(l - .27, t - .27, b.w + .54, b.d + .54)
      ctx.fillStyle = '#344153'
      ctx.shadowColor = '#1c273db0'
      for (const size of [38, 11]) {
        ctx.shadowBlur = size
        ctx.fillRect(l, t, b.w, b.d)
      }
      ctx.shadowBlur = 0
    }
  })
  const floor = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshLambertMaterial({ map: tex }))
  floor.rotation.x = -Math.PI / 2
  floor.position.set(x, y + h / 2, z)
  floor.receiveShadow = true
  return floor
}

function perimeter(scene: T.Scene, batch: Batch, b: Box) {
  const end = b.w > b.d
  const width = end ? b.w : b.d
  const yaw = end ? (b.z > 0 ? Math.PI : 0) : (b.x > 0 ? -Math.PI / 2 : Math.PI / 2)
  const x = b.x + Math.sin(yaw) * b.w / 2, z = b.z + Math.cos(yaw) * b.d / 2
  const top = b.y + b.h / 2
  const color = (end ? b.z : b.x) > 0 ? '#217a96' : '#c55032'
  batch.face(x, top, z, yaw)
  batch.box(steel, 0, -b.h / 2, -.55, width, b.h, 1)
  const n = Math.round(width / 4), span = width / n
  for (let i = 0; i < n; i++) {
    const p = (i + .5) * span - width / 2
    batch.box('#c5c8c0', p, -4.55, -.16, span - .04, 5.5, .32, .055)
    batch.box('#637683', p, -.76, -.22, span - .055, 1.42, .49, .06)
    batch.box(dark, p, -.88, .035, span - .36, .52, .06)
    batch.box('#9bbecb', p, -.69, .07, span - .45, .045, .02)
    batch.box(white, p, -1.69, .05, span - .03, .15, .23)
    batch.box('#4e616d', p, -7.66, .015, span - .04, .64, .14)
    batch.box(yellow, p, -7.37, .09, span - .1, .065, .016)
    if (i % 3 === 0) {
      batch.box(steel, p, -3.65, .015, .64, 8.35, .2, .08)
      batch.box(yellow, p, -1.45, .125, .4, 2.7, .1, .04)
      batch.box('#fffadb', p, -3, .124, .23, .09, .04)
    }
  }
  // Wayfinding sign and the maintenance gantry just above the parapet.
  const label = end ? (b.z > 0 ? '02' : '01') : (b.x > 0 ? '04' : '03')
  batch.box(dark, 0, -3.6, .135, 5.45, 5.45, .15, .07)
  batch.box(color, 0, -3.6, .22, 5.2, 5.2, .08)
  const sign = new T.Mesh(new T.PlaneGeometry(5, 5), new T.MeshLambertMaterial({
    transparent: true, map: texture(512, 512, c => {
      c.fillStyle = white
      c.textAlign = 'center'
      c.font = '900 335px Arial'
      c.fillText(label, 256, 351)
      c.font = 'bold 34px Arial'
      c.fillText('S  U  M  M  I  T', 256, 422)
      c.fillRect(64, 53, 384, 8)
    })
  }))
  sign.rotation.y = yaw
  sign.position.set(x + .27 * Math.sin(yaw), top - 3.6, z + .27 * Math.cos(yaw))
  scene.add(sign)
  for (const s of [-1, 1]) {
    const p = s * width * .29
    batch.box(steel, p, .75, -1.65, 5, 1.8, 2.6, .14)
    batch.box('#bcc5c4', p, 1.74, -1.65, 5.3, .24, 2.84, .06)
    for (let i = -4; i <= 4; i++) batch.box(dark, p + i * .46, .82, -.33, .33, 1.1, .08)
    batch.box(yellow, p, 1.42, -.27, 4.4, .12, .08)
    batch.box(steel, p, 3, -2, .12, 3, .12)
    batch.box('#ff6531', p, 4.5, -2, .17, .23, .17)
  }
  for (const height of [.25, 1.08]) batch.box(yellow, 0, height, -.64, width, .075, .075)
  for (let i = 0; i <= n; i++) batch.box(yellow, i * span - width / 2, .53, -.64, .075, 1.17, .075)
}

function block(batch: Batch, b: Box) {
  const step = b.kind === 'platform'
  const top = b.y + b.h / 2
  batch.face(b.x, top, b.z, 0)
  batch.box(dark, 0, -b.h / 2, 0, b.w, b.h, b.d, .09)
  batch.box(step ? '#c3c9c4' : '#65778a', 0, -.076, 0, b.w + .012, .17, b.d + .012, .045)
  for (let i = 0; i < 4; i++) {
    const yaw = i * Math.PI / 2, w = i % 2 ? b.d : b.w, reach = (i % 2 ? b.w : b.d) / 2
    batch.face(b.x + reach * Math.sin(yaw), top, b.z + reach * Math.cos(yaw), yaw)
    batch.box(step ? yellow : '#b1bac1', 0, -.215, .008, w - .16, .084, .024)
    const n = Math.max(1, Math.round(w / 2.5)), span = (w - .28) / n
    for (let j = 0; j < n; j++) {
      const p = span * (j - (n - 1) / 2)
      batch.box(step ? '#586b75' : '#7c909c', p, -b.h / 2 - .055, .002, span - .045, b.h - .54, .06, .025)
      if (!step) {
        batch.box('#596d78', p, -b.h + .42, .042, span - .12, .31, .025)
        for (let k = 0; k < 3; k++) batch.box(dark, p, -.55 - k * .12, .04, span * .52, .06, .024)
      }
    }
    for (const s of [-1, 1]) {
      const p = s * (w / 2 - .24)
      batch.box(steel, p, -b.h / 2 - .06, .04, .19, b.h - .48, .08, .026)
      batch.box(step ? yellow : white, p, -.41, .09, .12, .16, .03)
    }
    if (step) {
      batch.box(yellow, 0, .014, -.115, w - .11, .016, .105)
      for (let j = -1; j <= 1; j++) batch.box(white, j * .24, -.41, .091, .11, .21, .03, 0, -.48)
    } else {
      batch.box(yellow, -w * .31, -b.h * .51, .042, .28, b.h - .7, .025)
    }
  }
}

export function station(scene: T.Scene) {
  const batch = new Batch()
  for (const b of map.boxes) {
    if (b.kind === 'floor') scene.add(apron(b))
    else if (b.kind === 'wall') perimeter(scene, batch, b)
    else block(batch, b)
  }
  const building = batch.mesh()
  building.castShadow = true
  scene.add(building)
}
