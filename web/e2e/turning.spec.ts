import { expect, test } from '@playwright/test'

/**
 * Turn-aware Trial Room, measured: the garment wraps an elliptical torso, so as the person turns
 * its on-screen width must follow the body's outline 2·sqrt(a²cos²ψ + b²sin²ψ), fabric facing
 * away must not be drawn, the back panel must take over at 180°, and the near sleeve must go in
 * front of the body. The facing tracker must follow a full 360° turn.
 */
test('the cloth wraps the body as the person turns', async ({ page }) => {
  await page.goto('/')
  const r = await page.evaluate(async () => {
    const { buildRig, quadVisible } = await import('/src/lib/garmentWarp.ts')
    const garment = {
      img: document.createElement('canvas'), w: 400, h: 560,
      anchors: { neckX: 0.5, shoulderY: 0.05, torsoWidth: 0.5, torsoLeft: 0.25, torsoRight: 0.75, hemY: 1, aspect: 1.4, armpitY: 0.2,
        sleeves: { left: { rootX: 0.2, rootY: 0.1, tipX: 0.05, tipY: 0.3, rootHalf: 0.06, tipHalf: 0.05, acrossX: 0.5, acrossY: 0.8 },
          right: { rootX: 0.8, rootY: 0.1, tipX: 0.95, tipY: 0.3, rootHalf: 0.06, tipHalf: 0.05, acrossX: 0.5, acrossY: -0.8 } } },
    }
    const torsoLen = 220, cx = 360, span = 0.69 * torsoLen
    const shape = { chest: { a: 0.47, b: 0.34 }, hip: { a: 0.44, b: 0.35 } }
    const out: Record<string, unknown>[] = []
    for (const deg of [0, 45, 90, 135, 180, -90]) {
      const y = (deg * Math.PI) / 180
      const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }))
      const set = (i: number, x: number, yy: number) => { lm[i] = { x, y: yy, v: 0.99 } }
      const half = (span / 2) * Math.cos(y)
      set(12, cx - half, 300); set(11, cx + half, 300); set(24, cx - 0.6 * half, 520); set(23, cx + 0.6 * half, 520)
      set(14, cx - half - 20, 420); set(13, cx + half + 20, 420); set(16, cx - half - 25, 520); set(15, cx + half + 25, 520)
      const rig = buildRig(lm, garment, { ease: 1, length: 1 }, 8, {}, { yaw: y, ...shape, spanRatio: 0.69 })!
      // visible horizontal extent of the chest row (row 3) across both panels
      const row = 3
      let lo = Infinity, hi = -Infinity, frontQuads = 0, backQuads = 0, frontX = 0
      for (const [mesh, isBack] of [[rig.torso, false], [rig.back!, true]] as const) {
        for (let i = 0; i < mesh.dst[row].length - 1; i++) {
          if (!quadVisible(mesh, row, i)) continue
          const xs = [mesh.dst[row][i].x, mesh.dst[row][i + 1].x]
          lo = Math.min(lo, ...xs); hi = Math.max(hi, ...xs)
          if (isBack) backQuads++
          else { frontQuads++; frontX += (xs[0] + xs[1]) / 2 }
        }
      }
      // The cloth's own half-width and depth at this row: A from the front view, B = A·b/a.
      const A = Math.abs(rig.torso.dst[row][rig.torso.dst[row].length - 1].x - rig.torso.dst[row][0].x)
      out.push({ deg, width: hi - lo, frontQuads, backQuads, frontSide: frontQuads ? frontX / frontQuads - cx : 0,
        sleeveFront: rig.sleeves.map((s) => !!s.front), away: !!rig.away, A })
    }
    return out
  })
  console.log(JSON.stringify(r))
  const at = (d: number) => r.find((x) => x.deg === d) as { width: number; frontQuads: number; backQuads: number; frontSide: number; sleeveFront: boolean[]; away: boolean; A: number }
  const front = at(0)
  const a = front.width / 2                      // front: half-width
  const b = a * (0.34 * 0.65 + 0.35 * 0.35) / (0.47 * 0.65 + 0.44 * 0.35) // row 3 sits between chest and hip
  const expectW = (deg: number) => { const y = (deg * Math.PI) / 180; return 2 * Math.sqrt(a * a * Math.cos(y) ** 2 + b * b * Math.sin(y) ** 2) }

  expect(front.backQuads).toBe(0)                 // nothing of the back shows from the front
  expect(front.frontQuads).toBe(8)
  for (const d of [45, 90, 135]) {
    const w = at(d).width
    expect(Math.abs(w - expectW(d)) / expectW(d)).toBeLessThan(0.08) // outline follows the turn
  }
  expect(at(90).frontQuads).toBeGreaterThan(0)    // side-on: half front…
  expect(at(90).backQuads).toBeGreaterThan(0)     // …half back
  expect(at(90).frontSide).toBeGreaterThan(0)     // turned to their left: the front faces image right
  expect(at(-90).frontSide).toBeLessThan(0)
  expect(at(180).frontQuads).toBe(0)              // back to the camera: only the back panel
  expect(at(180).backQuads).toBe(8)
  expect(at(180).away).toBe(true)
  // Sleeves: [person's right arm, person's left arm]. Turned left → the right arm is near.
  expect(at(90).sleeveFront).toEqual([true, false])
  expect(at(-90).sleeveFront).toEqual([false, true])
  expect(at(180).sleeveFront).toEqual([false, false])
})

test('the facing tracker follows a full turn', async ({ page }) => {
  await page.goto('/')
  const errs = await page.evaluate(async () => {
    const { FacingTracker } = await import('/src/lib/facing.ts')
    const t = new FacingTracker()
    const torso = 220, cx = 360, span = 0.69 * torso
    const errors: number[] = []
    for (let k = 0; k <= 72; k++) {
      const deg = k * 5                    // 0 → 360, turning to their left
      const y = (deg * Math.PI) / 180
      const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }))
      const half = (span / 2) * Math.cos(y)
      const faceVis = Math.cos(y) > -0.1 ? 0.95 : 0.1
      lm[11] = { x: cx + half, y: 300, v: 0.99 }; lm[12] = { x: cx - half, y: 300, v: 0.99 }
      lm[23] = { x: cx + 0.6 * half, y: 520, v: 0.99 }; lm[24] = { x: cx - 0.6 * half, y: 520, v: 0.99 }
      lm[0] = { x: cx + 0.25 * torso * Math.sin(y), y: 200, v: faceVis }
      lm[2] = { ...lm[0] }; lm[5] = { ...lm[0] }
      const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }))
      world[11] = { x: 0.2 * Math.cos(y), y: -0.5, z: 0.2 * Math.sin(y) }
      world[12] = { x: -0.2 * Math.cos(y), y: -0.5, z: -0.2 * Math.sin(y) }
      const f = t.update(lm, world)
      const truth = Math.atan2(Math.sin(y), Math.cos(y))
      const e = Math.abs(Math.atan2(Math.sin(f.yaw - truth), Math.cos(f.yaw - truth))) * 180 / Math.PI
      if (k > 3) errors.push(e)
    }
    errors.sort((p, q) => p - q)
    return { median: errors[Math.floor(errors.length / 2)], p90: errors[Math.floor(errors.length * 0.9)] }
  })
  console.log('facing error (deg):', JSON.stringify(errs))
  expect(errs.median).toBeLessThan(10)
  expect(errs.p90).toBeLessThan(30)
})
