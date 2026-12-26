import { expect, test } from '@playwright/test'

/**
 * Cloth physics, measured: a hand placed at the hem must push the cloth away, the cloth must
 * hang under gravity with the body still, and spring back once the hand leaves.
 */
test('cloth reacts to a hand and settles back', async ({ page }) => {
  await page.goto('/')
  const r = await page.evaluate(async () => {
    const { buildRig, ClothSim } = await import('/src/lib/garmentWarp.ts')
    const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }))
    const set = (i: number, x: number, y: number) => { lm[i] = { x, y, v: 0.99 } }
    // A person standing in a 720×960 frame (camera coordinates).
    set(12, 300, 300); set(11, 420, 300); set(14, 280, 420); set(13, 440, 420); set(16, 270, 520); set(15, 450, 520)
    set(24, 320, 520); set(23, 400, 520)
    const garment = {
      img: document.createElement('canvas'), w: 400, h: 560,
      anchors: { neckX: 0.5, shoulderY: 0.05, torsoWidth: 0.5, torsoLeft: 0.25, torsoRight: 0.75, hemY: 1, aspect: 1.4, armpitY: 0, sleeves: {} },
    }
    const sim = new ClothSim()
    const rig0 = buildRig(lm, garment, { ease: 1, length: 1 })!
    const hemRow = rig0.torso.dst.length - 1
    const mid = Math.floor(rig0.torso.dst[hemRow].length / 2)
    const target = rig0.torso.dst[hemRow][mid]
    let mesh = sim.step(rig0, 1 / 60)
    for (let i = 0; i < 90; i++) mesh = sim.step(buildRig(lm, garment)!, 1 / 60)
    const restDrop = mesh.dst[hemRow][mid].y - target.y // gravity sag with the body still

    // Put a hand exactly on the hem point.
    set(19, target.x, target.y - 5); set(15, target.x, target.y - 40)
    for (let i = 0; i < 20; i++) mesh = sim.step(buildRig(lm, garment)!, 1 / 60)
    const pushed = Math.hypot(mesh.dst[hemRow][mid].x - target.x, mesh.dst[hemRow][mid].y - target.y)
    const handDist = Math.hypot(mesh.dst[hemRow][mid].x - target.x, mesh.dst[hemRow][mid].y - (target.y - 5))

    // Take the hand away; the cloth should come back near its resting place.
    set(19, 0, 0); lm[19].v = 0; set(15, 450, 520)
    for (let i = 0; i < 120; i++) mesh = sim.step(buildRig(lm, garment)!, 1 / 60)
    const back = Math.hypot(mesh.dst[hemRow][mid].x - target.x, mesh.dst[hemRow][mid].y - target.y - restDrop)
    const torsoLen = rig0.torsoLen
    return { restDrop, pushed, handDist, back, torsoLen }
  })
  console.log('cloth physics:', JSON.stringify(r))
  expect(r.restDrop).toBeGreaterThan(0)                      // hangs under gravity
  expect(r.restDrop).toBeLessThan(0.15 * r.torsoLen)         // but doesn't stretch away
  expect(r.handDist).toBeGreaterThanOrEqual(0.1 * r.torsoLen) // the hand pushed the cloth out of its way
  expect(r.pushed).toBeGreaterThan(5)
  expect(r.back).toBeLessThan(3)                             // and it settles back after
})
