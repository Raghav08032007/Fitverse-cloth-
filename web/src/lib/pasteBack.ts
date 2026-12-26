/**
 * AI photo at full size. The try-on engine paints at about 576×768 (FASHN VTON), so its picture
 * looks soft next to a phone photo. Only what it changed (the clothes, plus arms or legs it painted
 * where old sleeves or trousers were) is taken from it, scaled up; the face, hands, hair, phone,
 * background and everything else keep the original photo's sharpness.
 *
 * Changed: the colour difference between the two pictures at the engine's size (both lightly
 * blurred, so its slight re-rendering of everything doesn't count) above CHANGED, with small holes
 * filled and specks dropped. Only changed regions that touch the person count (from the body
 * segmenter's outline of the original), so a door handle or poster the engine happened to repaint
 * stays as it was. Within those, only pixels where there is a person, in the photo or in the AI
 * picture, are taken: the engine also repaints background next to the body (a gate's bars beside
 * the shoulder, the lettering on a sign), and a repaint joined to the new clothes used to come
 * along. The mask is feathered and scaled up for the blend.
 *
 * Where the old clothes were bigger than the new ones (a long coat under a short kurta, a loose
 * shirt under a fitted tee) the engine's own background shows through, and it repaints walls a
 * little lighter or warmer: the old outline stayed visible as a halo. Those pixels are shifted by
 * the local colour difference between the two pictures, measured on nearby background that both
 * show (see matchBackground).
 */

/** The body segmenter's class mask for the original photo (0 = background). */
export type PersonMask = { data: Uint8Array; w: number; h: number }

/** Colour difference (0–255, luma-weighted) above which a pixel counts as changed. Unchanged
 *  areas differ by about 2–6 after the engine's round trip; new clothes by 80 or more. */
export const CHANGED = 20

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image()
    i.onload = () => res(i)
    i.onerror = () => rej(new Error('image failed'))
    i.src = src
  })
}

/** Binary mask (0/1) grown by r pixels (square), two passes per axis. */
function grow(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const o = y * w
    let last = -1e9
    for (let x = 0; x < w; x++) { if (m[o + x]) last = x; if (x - last <= r) tmp[o + x] = 1 }
    last = 1e9
    for (let x = w - 1; x >= 0; x--) { if (m[o + x]) last = x; if (last - x <= r) tmp[o + x] = 1 }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; if (y - last <= r) out[y * w + x] = 1 }
    last = 1e9
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= r) out[y * w + x] = 1 }
  }
  return out
}
const invert = (m: Uint8Array) => { const o = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) o[i] = m[i] ? 0 : 1; return o }
const shrink = (m: Uint8Array, w: number, h: number, r: number) => invert(grow(invert(m), w, h, r))

/** Keep the 4-connected regions of m that overlap the person. */
function touchingPerson(m: Uint8Array, w: number, h: number, person: PersonMask): Uint8Array {
  const out = new Uint8Array(w * h), seen = new Uint8Array(w * h), stack: number[] = []
  const isPerson = (p: number) => {
    const x = p % w, y = (p - x) / w
    return person.data[Math.min(person.h - 1, Math.floor((y * person.h) / h)) * person.w + Math.min(person.w - 1, Math.floor((x * person.w) / w))] !== 0
  }
  const region: number[] = []
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || seen[s]) continue
    region.length = 0
    let touches = false
    stack.push(s); seen[s] = 1
    while (stack.length) {
      const p = stack.pop()!
      region.push(p)
      if (!touches && isPerson(p)) touches = true
      const x = p % w
      if (x > 0 && m[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1) }
      if (x < w - 1 && m[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1) }
      if (p >= w && m[p - w] && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w) }
      if (p < w * (h - 1) && m[p + w] && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w) }
    }
    if (touches) for (const p of region) out[p] = 1
  }
  return out
}

/** Where either mask (sampled at w×h) has a person, grown by r pixels for the seam. */
function people(w: number, h: number, masks: PersonMask[], r: number): Uint8Array {
  const out = new Uint8Array(w * h)
  for (const k of masks) {
    for (let y = 0; y < h; y++) {
      const row = Math.min(k.h - 1, Math.floor((y * k.h) / h)) * k.w
      for (let x = 0; x < w; x++) if (k.data[row + Math.min(k.w - 1, Math.floor((x * k.w) / w))] !== 0) out[y * w + x] = 1
    }
  }
  return grow(out, w, h, r)
}

/** Sample a person mask at w×h: 1 where there is a person. */
function sample(k: PersonMask, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = Math.min(k.h - 1, Math.floor((y * k.h) / h)) * k.w
    for (let x = 0; x < w; x++) out[y * w + x] = k.data[row + Math.min(k.w - 1, Math.floor((x * k.w) / w))] !== 0 ? 1 : 0
  }
  return out
}

/** Box sums of v over a (2r+1)² window, via a summed-area table. */
function boxSum(v: Float32Array, w: number, h: number, r: number): Float32Array {
  const sat = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) { row += v[y * w + x]; sat[(y + 1) * (w + 1) + x + 1] = sat[y * (w + 1) + x + 1] + row }
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1)
      out[y * w + x] = sat[y1 * (w + 1) + x1] - sat[y0 * (w + 1) + x1] - sat[y1 * (w + 1) + x0] + sat[y0 * (w + 1) + x0]
    }
  }
  return out
}

/**
 * Shift the AI picture's background, where it is taken (m) but the AI picture shows no person,
 * by the local colour difference orig − ai measured on background both pictures show and that
 * is not taken. ai is changed in place (RGBA at w×h); orig/aiBlur are the lightly blurred pair.
 * Returns how many pixels were shifted.
 */
export function matchBackground(ai: Uint8ClampedArray, orig: Uint8ClampedArray, aiBlur: Uint8ClampedArray, w: number, h: number,
  m: Uint8Array, person: PersonMask, aiPerson: PersonMask): number {
  const pa = sample(person, w, h), pb = sample(aiPerson, w, h)
  const known = new Float32Array(w * h), d = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)]
  let todo = 0
  for (let p = 0; p < w * h; p++) {
    if (m[p] && !pb[p]) todo++
    if (m[p] || pa[p] || pb[p]) continue
    known[p] = 1
    for (let c = 0; c < 3; c++) d[c][p] = orig[p * 4 + c] - aiBlur[p * 4 + c]
  }
  if (!todo) return 0
  // Nearby background first; a wider window, then the whole picture, for pixels far from any.
  const r = Math.max(8, Math.round(Math.min(w, h) / 10))
  const near = { k: boxSum(known, w, h, r), s: d.map((v) => boxSum(v, w, h, r)) }
  const wide = { k: boxSum(known, w, h, 4 * r), s: d.map((v) => boxSum(v, w, h, 4 * r)) }
  let all = 0
  const mean = [0, 0, 0]
  for (let p = 0; p < w * h; p++) if (known[p]) { all++; for (let c = 0; c < 3; c++) mean[c] += d[c][p] }
  if (all < 20) return 0
  let done = 0
  for (let p = 0; p < w * h; p++) {
    if (!m[p] || pb[p]) continue
    const src = near.k[p] >= 20 ? near : wide.k[p] >= 20 ? wide : null
    for (let c = 0; c < 3; c++) ai[p * 4 + c] = ai[p * 4 + c] + (src ? src.s[c][p] / src.k[p] : mean[c] / all)
    done++
  }
  return done
}

/** Which pixels (at the AI picture's size) to take from the AI picture. aiPerson: the body
 *  segmenter's outline of the AI picture itself (new clothes that reach past the old outline,
 *  such as a dress over trousers). */
export function changedMask(orig: Uint8ClampedArray, ai: Uint8ClampedArray, w: number, h: number, person: PersonMask | null, aiPerson: PersonMask | null = null): Uint8Array {
  let m: Uint8Array = new Uint8Array(w * h)
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    const dr = orig[i] - ai[i], dg = orig[i + 1] - ai[i + 1], db = orig[i + 2] - ai[i + 2]
    m[p] = Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db) > CHANGED ? 1 : 0
  }
  const r = Math.max(2, Math.round(Math.min(w, h) / 120))
  m = shrink(grow(m, w, h, r), w, h, r)   // fill small holes inside the clothes
  m = grow(shrink(m, w, h, 2), w, h, 2)   // drop specks and thin threads
  if (!person) return m
  m = touchingPerson(m, w, h, person)
  if (aiPerson) {
    const zone = people(w, h, [person, aiPerson], 2)
    for (let p = 0; p < w * h; p++) if (!zone[p]) m[p] = 0
  }
  return m
}

/**
 * The original photo with the AI picture's changes pasted in at full size, as a JPEG data URL.
 * Returns the AI picture unchanged if it isn't the same shape as the photo (the engine keeps the
 * photo's shape, so that means something else framed it) or isn't smaller than it.
 * outlineOf: the body segmenter, run on the AI picture (see changedMask).
 */
export async function pasteBack(original: HTMLCanvasElement, aiSrc: string, person: PersonMask | null,
  outlineOf?: (img: HTMLImageElement) => Promise<PersonMask | null>): Promise<string> {
  const ai = await loadImg(aiSrc)
  const W = original.width, H = original.height
  const w = ai.naturalWidth, h = ai.naturalHeight
  if (!w || !h || w >= W || Math.abs(w / h - W / H) > 0.02) return aiSrc
  const small = document.createElement('canvas')
  small.width = w; small.height = h
  const s = small.getContext('2d', { willReadFrequently: true })!
  s.filter = 'blur(1.5px)'
  s.drawImage(original, 0, 0, w, h)
  const A = s.getImageData(0, 0, w, h).data
  s.clearRect(0, 0, w, h)
  s.drawImage(ai, 0, 0, w, h)
  const B = s.getImageData(0, 0, w, h).data
  s.filter = 'none'
  const aiPerson = person && outlineOf ? await outlineOf(ai).catch(() => null) : null
  const m = changedMask(A, B, w, h, person, aiPerson)

  const mc = document.createElement('canvas')
  mc.width = w; mc.height = h
  const mx = mc.getContext('2d')!
  const img = mx.createImageData(w, h)
  for (let p = 0; p < w * h; p++) img.data[p * 4 + 3] = m[p] ? 255 : 0
  mx.putImageData(img, 0, 0)

  // The AI picture, with its uncovered background matched to the photo's colours.
  const src = document.createElement('canvas')
  src.width = w; src.height = h
  const sc = src.getContext('2d', { willReadFrequently: true })!
  sc.drawImage(ai, 0, 0, w, h)
  if (person && aiPerson) {
    const px = sc.getImageData(0, 0, w, h)
    if (matchBackground(px.data, A, B, w, h, m, person, aiPerson)) sc.putImageData(px, 0, 0)
  }

  const layer = document.createElement('canvas')
  layer.width = W; layer.height = H
  const l = layer.getContext('2d')!
  l.imageSmoothingQuality = 'high'
  l.drawImage(src, 0, 0, W, H)
  l.globalCompositeOperation = 'destination-in'
  l.filter = `blur(${Math.max(1, W / 400).toFixed(1)}px)` // feathered seam
  l.drawImage(mc, 0, 0, W, H)
  l.filter = 'none'

  const out = document.createElement('canvas')
  out.width = W; out.height = H
  const o = out.getContext('2d')!
  o.drawImage(original, 0, 0)
  o.drawImage(layer, 0, 0)
  return out.toDataURL('image/jpeg', 0.92)
}
