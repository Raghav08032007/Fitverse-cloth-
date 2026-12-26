/**
 * Garment anchors from a cut-out's alpha, the same way the server finds them for product photos
 * (api/fitverse_api/measure/garment.py · anchors and _sleeve), so a design drawn in the browser
 * goes onto the body in the Trial Room exactly like a photographed garment. Kept line for line
 * with the Python; e2e/phase7.spec.ts checks both give the same numbers on the same picture.
 */

export type SleeveA = { rootX: number; rootY: number; tipX: number; tipY: number; rootHalf: number; tipHalf: number; acrossX: number; acrossY: number }
export type CutAnchors = {
  box: number[]; neckX: number; shoulderY: number; torsoWidth: number; torsoLeft: number; torsoRight: number
  sleeves: { left?: SleeveA; right?: SleeveA }; armpitY: number; hemY: number; aspect: number
}

/** numpy.percentile with linear interpolation */
function percentile(sorted: Float64Array | number[], q: number): number {
  const n = sorted.length
  if (!n) return 0
  const pos = (q / 100) * (n - 1)
  const lo = Math.floor(pos), hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y)
  const n = s.length
  // numpy.median: mean of the two middle values; anchors() then takes int()
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2
}

function sleeve(mask: Uint8Array, W: number, side: 'left' | 'right', torsoLeft: number, torsoRight: number, top: number, armpit: number, total: number) {
  const margin = Math.max(2, Math.trunc(0.02 * W))
  const x0 = side === 'left' ? 0 : torsoRight + margin
  const x1 = side === 'left' ? Math.max(0, torsoLeft - margin) : W
  if (x1 <= x0 || armpit <= 0) return null
  const px: number[] = [], py: number[] = []
  for (let y = top; y < top + armpit; y++) {
    const row = y * W
    for (let x = x0; x < x1; x++) if (mask[row + x]) { px.push(x); py.push(y) }
  }
  if (px.length === 0 || px.length < 0.004 * total) return null
  const n = px.length
  let cx = 0, cy = 0
  for (let i = 0; i < n; i++) { cx += px[i]; cy += py[i] }
  cx /= n; cy /= n
  // covariance (numpy.cov: n − 1) and its principal axis
  let sxx = 0, syy = 0, sxy = 0
  for (let i = 0; i < n; i++) { const dx = px[i] - cx, dy = py[i] - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy }
  sxx /= n - 1; syy /= n - 1; sxy /= n - 1
  const tr = sxx + syy, det = sxx * syy - sxy * sxy
  const l1 = tr / 2 + Math.sqrt(Math.max(0, (tr * tr) / 4 - det))
  let ux: number, uy: number
  if (Math.abs(sxy) > 1e-12) { ux = l1 - syy; uy = sxy } else if (sxx >= syy) { ux = 1; uy = 0 } else { ux = 0; uy = 1 }
  const ul = Math.hypot(ux, uy); ux /= ul; uy /= ul
  const outward = side === 'left' ? -1 : 1
  if (ux * outward < 0) { ux = -ux; uy = -uy }
  const nx = -uy, ny = ux
  const t = new Float64Array(n), v = new Float64Array(n)
  for (let i = 0; i < n; i++) { const dx = px[i] - cx, dy = py[i] - cy; t[i] = dx * ux + dy * uy; v[i] = dx * nx + dy * ny }
  const ts = Float64Array.from(t).sort()
  const t0 = percentile(ts, 1), t1 = percentile(ts, 99)
  const span = Math.max(1e-6, t1 - t0)
  const end = (sel: (ti: number) => boolean) => {
    const vv: number[] = []
    for (let i = 0; i < n; i++) if (sel(t[i])) vv.push(v[i])
    vv.sort((a, b) => a - b)
    const lo = percentile(vv, 3), hi = percentile(vv, 97)
    return [(lo + hi) / 2, (hi - lo) / 2]
  }
  const [rootMid, rootHalf] = end((ti) => ti <= t0 + 0.18 * span)
  const [tipMid, tipHalf] = end((ti) => ti >= t1 - 0.18 * span)
  return {
    root: [cx + ux * t0 + nx * rootMid, cy + uy * t0 + ny * rootMid], tip: [cx + ux * t1 + nx * tipMid, cy + uy * t1 + ny * tipMid],
    rootHalf, tipHalf, across: [nx, ny],
  }
}

const r4 = (x: number) => Math.round(x * 1e4) / 1e4

/** Anchors of the opaque part (alpha > 127) of an RGBA image, as fractions of its bounding box. */
export function anchorsFromAlpha(rgba: Uint8ClampedArray, W: number, H: number): CutAnchors | null {
  const mask = new Uint8Array(W * H)
  let top = H, bottom = -1, left = W, right = -1, total = 0, sumX = 0
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (rgba[(y * W + x) * 4 + 3] > 127) {
      mask[y * W + x] = 1; total++; sumX += x
      if (y < top) top = y; if (y > bottom) bottom = y; if (x < left) left = x; if (x > right) right = x
    }
  }
  if (total < 500) return null
  const h = bottom - top + 1, w = right - left + 1
  const widths = new Float64Array(h)
  for (let y = top; y <= bottom; y++) { let c = 0; for (let x = 0; x < W; x++) c += mask[y * W + x]; widths[y - top] = c }
  const cxAll = sumX / total
  const lefts: number[] = [], rights: number[] = []
  for (let y = top + Math.trunc(0.30 * h); y <= top + Math.trunc(0.60 * h); y++) {
    const c = Math.round(cxAll)
    if (!mask[y * W + c]) continue
    let l = c; while (l > 0 && mask[y * W + l - 1]) l--
    let r = c; while (r < W - 1 && mask[y * W + r + 1]) r++
    lefts.push(l); rights.push(r)
  }
  let torsoLeft: number, torsoRight: number
  if (lefts.length) { torsoLeft = Math.trunc(median(lefts)); torsoRight = Math.trunc(median(rights)) }
  else { torsoLeft = left + Math.trunc(0.2 * w); torsoRight = right - Math.trunc(0.2 * w) }
  const torsoW = torsoRight - torsoLeft + 1
  let shoulderRow = -1
  for (let i = 0; i < h; i++) if (widths[i] >= 0.85 * torsoW) { shoulderRow = i; break }
  if (shoulderRow < 0) shoulderRow = Math.trunc(0.12 * h)
  let wide = -1
  for (let i = 0; i < Math.trunc(0.5 * h); i++) if (widths[i] > 1.15 * torsoW) { wide = i; break }
  let armpit = 0
  if (wide >= 0) {
    let back = -1
    for (let i = wide; i < h; i++) if (widths[i] <= 1.08 * torsoW) { back = i - wide; break }
    armpit = Math.min(back >= 0 ? wide + back : Math.trunc(0.4 * h), Math.trunc(0.5 * h))
  }
  const sleeves: CutAnchors['sleeves'] = {}
  for (const side of ['left', 'right'] as const) {
    const sl = sleeve(mask, W, side, torsoLeft, torsoRight, top, armpit, total)
    if (sl) sleeves[side] = {
      rootX: r4((sl.root[0] - left) / w), rootY: r4((sl.root[1] - top) / h), tipX: r4((sl.tip[0] - left) / w), tipY: r4((sl.tip[1] - top) / h),
      rootHalf: r4(sl.rootHalf / w), tipHalf: r4(sl.tipHalf / w), acrossX: r4(sl.across[0]), acrossY: r4(sl.across[1]),
    }
  }
  const anySleeve = !!(sleeves.left || sleeves.right)
  return {
    box: [left, top, w, h], neckX: r4((cxAll - left) / w), shoulderY: r4(shoulderRow / h), torsoWidth: r4(torsoW / w),
    torsoLeft: r4((torsoLeft - left) / w), torsoRight: r4((torsoRight - left) / w), sleeves,
    armpitY: anySleeve ? r4(armpit / h) : 0, hemY: 1, aspect: r4(h / w),
  }
}
