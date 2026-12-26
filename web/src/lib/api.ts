import { common, currentLang, translator as wordsFor, useWording, type Lang } from './i18n'

/** In review mode, the server marks its own sentences so a reviewer can tap them (only for reviewers). */
const reviewHeader = (): Record<string, string> => (useWording.getState().reviewing ? { 'X-FitVerse-Review': '1' } : {})

export type User = { id: number; email: string; name: string; language?: Lang | null; createdAt: string; isAdmin?: boolean; reviewLanguages?: Lang[] }

export class ApiError extends Error {
  status: number
  code: string
  fields: Record<string, string>
  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.fields = fields
  }
}

async function request<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      // the server writes fit text and error messages in the shopper's language
      headers: { 'X-FitVerse-Lang': currentLang(), ...reviewHeader(), ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'offline', wordsFor(common, currentLang())('offline'))
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const e = data?.error ?? {}
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? wordsFor(common, currentLang())('error'), e.fields ?? {})
  }
  return data as T
}

export type MeasureKey = 'height' | 'neck' | 'shoulder' | 'chest' | 'waist' | 'hip' | 'thigh' | 'sleeve' | 'torso' | 'inseam' | 'outseam'
export type Profile = {
  id: number
  source: 'scan' | 'manual' | 'edited'
  values: Partial<Record<MeasureKey, number>>
  confidence: Partial<Record<MeasureKey, 'good' | 'low' | 'you'>>
  createdAt: string
}
export type GarmentCutout = {
  image: string
  anchors: { neckX: number; shoulderY: number; torsoWidth: number; hemY: number; aspect: number; box: number[] }
  /** Set when the picture showed someone wearing it: only the garment was kept. kind: top or dress
   * (full length: a dress, saree or long kurta); filled: by the AI engine, or roughly without it. */
  worn?: boolean; kind?: 'top' | 'dress' | null; filled?: 'engine' | 'rough' | null
}

/** Photo uploads: multipart with the header a cross-site form can't send. */
async function upload<T>(path: string, form: FormData, method: 'POST' | 'PUT' = 'POST'): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, { method, body: form, credentials: 'same-origin', headers: { 'X-FitVerse': '1', 'X-FitVerse-Lang': currentLang(), ...reviewHeader() } })
  } catch {
    throw new ApiError(0, 'offline', wordsFor(common, currentLang())('offline'))
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const e = data?.error ?? {}
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? wordsFor(common, currentLang())('error'), e.fields ?? {})
  }
  return data as T
}

export type Features = { realisticTryOn: boolean; body3d: boolean; email: boolean }
export const getFeatures = () => request<Features>('/features')

export const api = {
  session: () => request<{ user: User | null }>('/auth/session'),
  signup: (body: { name: string; email: string; password: string; acceptPrivacy: boolean; language?: Lang }) =>
    request<{ user: User }>('/auth/signup', { method: 'POST', body }),
  login: (body: { email: string; password: string }) => request<{ user: User }>('/auth/login', { method: 'POST', body }),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  logoutAll: () => request<void>('/auth/logout-all', { method: 'POST' }),
  forgot: (email: string) => request<{ ok: boolean; message: string }>('/auth/forgot', { method: 'POST', body: { email } }),
  reset: (token: string, password: string) => request<{ user: User }>('/auth/reset', { method: 'POST', body: { token, password } }),
  updateMe: (body: { name?: string; language?: Lang }) => request<{ user: User }>('/me', { method: 'PATCH', body }),
  deleteMe: (body: { password: string }) => request<void>('/me', { method: 'DELETE', body }),

  measurements: () => request<{ profile: Profile | null; history: number }>('/measurements'),
  history: () => request<{ profiles: Profile[] }>('/measurements/history'),
  saveMeasurements: (values: Partial<Record<MeasureKey, number | null>>) =>
    request<{ profile: Profile }>('/measurements', { method: 'PUT', body: { values } }),
  deleteMeasurements: () => request<void>('/measurements', { method: 'DELETE' }),
  /** Up to 3 photos per view; the server keeps the median of each measurement. */
  scan: (front: Blob | Blob[], side: Blob | Blob[] | null, heightCm: number | null) => {
    const f = new FormData()
    if (heightCm) f.append('heightCm', String(heightCm))
    ;[front].flat().forEach((b, i) => f.append('front', b, `front-${i}.jpg`))
    if (side) [side].flat().forEach((b, i) => f.append('side', b, `side-${i}.jpg`))
    return upload<{ profile: Profile; notes: string[]; heightEstimate: { cm: number; plusMinus: number } | null }>('/measurements/scan', f)
  },
  /** 360° scan: frames of a slow turn, each with its turn angle in degrees. */
  scan360: (frames: Blob[], yaws: number[], heightCm: number | null) => {
    const f = new FormData()
    if (heightCm) f.append('heightCm', String(heightCm))
    frames.forEach((b, i) => f.append('frame', b, `turn-${i}.jpg`))
    f.append('yaws', yaws.map((y) => y.toFixed(1)).join(','))
    return upload<{ profile: Profile; notes: string[]; frames: number; heightEstimate: { cm: number; plusMinus: number } | null }>('/measurements/scan360', f)
  },
  garment: (photo: Blob) => {
    const f = new FormData()
    f.append('photo', photo, 'garment.jpg')
    return upload<GarmentCutout>('/trial/garment', f)
  },
  /** Photo mode's Arm outline: the photo and its 33 pose points (0..1) → a mask of each arm. */
  arms: (photo: Blob, points: number[][]) => {
    const f = new FormData()
    f.append('photo', photo, 'photo.jpg')
    f.append('points', JSON.stringify(points))
    return upload<ArmOutline>('/trial/arms', f)
  },
  /** Old clothes away (photo mode): the photo, the new garment's shape as drawn (PNG, same size),
   *  its category and the 33 pose points (0..1) → a PNG patch to lay over the photo (alpha = where),
   *  or null when none of the old clothes shows. Throws when the engine is off or busy. */
  clean: async (photo: Blob, keep: Blob, category: string, points: number[][]): Promise<Blob | null> => {
    const f = new FormData()
    f.append('photo', photo, 'photo.jpg')
    f.append('keep', keep, 'keep.png')
    f.append('category', category)
    f.append('points', JSON.stringify(points))
    let res: Response
    try {
      res = await fetch('/api/v1/trial/clean', { method: 'POST', body: f, credentials: 'same-origin', headers: { 'X-FitVerse': '1', 'X-FitVerse-Lang': currentLang() } })
    } catch {
      throw new ApiError(0, 'offline', wordsFor(common, currentLang())('offline'))
    }
    if (res.status === 204) return null
    if (!res.ok || !(res.headers.get('Content-Type') ?? '').startsWith('image/png')) {
      const e = (await res.json().catch(() => null))?.error ?? {}
      throw new ApiError(res.status, e.code ?? 'error', e.message ?? '')
    }
    return res.blob()
  },
}

export type ArmOutline = {
  w: number; h: number
  /** PNG, base64: red = left arm, green = right arm (the person's own sides) */
  mask: string
  arms: Record<'left' | 'right', { ok: boolean; score?: number; inside?: number; along?: number; why?: string }>
}

export const MEASURE_LABEL: Record<MeasureKey, string> = {
  height: 'Height', neck: 'Neck', shoulder: 'Shoulder width', chest: 'Chest', waist: 'Waist', hip: 'Hips', thigh: 'Thigh',
  sleeve: 'Sleeve length', torso: 'Torso length', inseam: 'Inseam', outseam: 'Outseam',
}
export const MEASURE_HINT: Record<MeasureKey, string> = {
  height: 'Without shoes', neck: 'Around the narrowest part, where a collar sits', thigh: 'Around the top of one leg',
  shoulder: 'Shoulder point to shoulder point', chest: 'Around the fullest part',
  waist: 'Around the narrowest part', hip: 'Around the fullest part of the hips', sleeve: 'Shoulder to wrist, arm relaxed',
  torso: 'Shoulder line to hip line', inseam: 'Crotch to ankle', outseam: 'Waist to floor',
}

// ------------------------------------------------------------------ Phase 2: Fit Check & Stores

export type Brand = { id: number; name: string; slug: string; city: string | null; exchangeDays: number }
export type GarmentSize = { label: string; chest?: number; waist?: number; hip?: number; shoulder?: number; sleeve?: number; length?: number; inseam?: number }
export type Product = {
  id: number; sku: string; name: string; category: string; categoryLabel: string; fitStyle: string; priceInr: number | null
  active: boolean; tagCode: string; brand: Brand; image: string | null; anchors?: GarmentCutout['anchors'] | null
  sizes: GarmentSize[]; path: string
}
export type ZoneResult = { zone: string; ease: number; status: 'snug' | 'ideal' | 'relaxed'; offBy: number }
export type SizeResult = { size: string; score: number; verdict: 'green' | 'amber' | 'red'; misfit: number; summary: string; alteration: string | null; zones: ZoneResult[] }
export type FitResult = { recommended: SizeResult; sizes: SizeResult[]; basedOn: { measuredAt: string; source: string; uncertain: string[] }; category: string; fitStyle: string; learned?: string | null }
export type Verification = { code: string; size: string; score: number; status: string; issuedAt: string; exchangeUntil: string; valid: boolean; product: { sku: string; name: string }; brand: Brand }
export type ApiKeyInfo = { id: number; kind: 'pk' | 'sk'; mode: 'live' | 'test'; hint: string; domains: string[]; usage: number; createdAt: string; revoked: boolean }
export type Insights = {
  totals: Record<string, number>; products: ({ sku: string; name: string } & Record<string, number | string>)[]
  returnsBySize: Record<string, number>; recommendedSizes: Record<string, number>; viewSources: Record<string, number>
  returnReasons: string[]; apiUsage: number
}
export type ProductInput = { sku: string; name: string; category: string; fitStyle: string; priceInr: number | null; active: boolean; sizes: GarmentSize[] }

export const CATEGORIES: [string, string][] = [
  ['kurta', 'Kurta'], ['shirt', 'Shirt'], ['tshirt', 'T-shirt'], ['kurti', 'Kurti'], ['blouse', 'Blouse'],
  ['dress', 'Dress'], ['trousers', 'Trousers'], ['jeans', 'Jeans'],
]
export const GARMENT_FIELDS: { key: keyof GarmentSize; label: string }[] = [
  { key: 'chest', label: 'Chest' }, { key: 'waist', label: 'Waist' }, { key: 'hip', label: 'Hips' }, { key: 'shoulder', label: 'Shoulder' },
  { key: 'sleeve', label: 'Sleeve' }, { key: 'length', label: 'Length' }, { key: 'inseam', label: 'Inseam' },
]

export const store = {
  myBrand: () => request<{ brand: Brand | null }>('/brand'),
  createBrand: (b: { name: string; city?: string; exchangeDays?: number; ref?: string }) => request<{ brand: Brand }>('/brand', { method: 'POST', body: b }),
  products: () => request<{ products: Product[] }>('/brand/products'),
  product: (id: number) => request<{ product: Product }>(`/brand/products/${id}`),
  createProduct: (p: ProductInput) => request<{ product: Product }>('/brand/products', { method: 'POST', body: p }),
  updateProduct: (id: number, p: ProductInput) => request<{ product: Product }>(`/brand/products/${id}`, { method: 'PUT', body: p }),
  deleteProduct: (id: number) => request<void>(`/brand/products/${id}`, { method: 'DELETE' }),
  productPhoto: (id: number, photo: Blob) => { const f = new FormData(); f.append('photo', photo, 'garment.jpg'); return upload<{ product: Product }>(`/brand/products/${id}/photo`, f) },
  importCsv: (file: Blob) => { const f = new FormData(); f.append('file', file, 'products.csv'); return upload<{ created: number; updated: number; errors: { row: number | string; error: string }[] }>('/brand/products/import', f) },
  keys: () => request<{ keys: ApiKeyInfo[] }>('/brand/keys'),
  createKey: (k: { kind: 'pk' | 'sk'; mode: 'live' | 'test'; domains: string[] }) => request<{ key: ApiKeyInfo; secret: string }>('/brand/keys', { method: 'POST', body: k }),
  revokeKey: (id: number) => request<void>(`/brand/keys/${id}`, { method: 'DELETE' }),
  insights: () => request<Insights>('/brand/insights'),
  lookup: (code: string) => request<{ verification: Verification }>(`/verifications/${encodeURIComponent(code)}`),
  redeem: (code: string) => request<{ verification: Verification }>(`/verifications/${encodeURIComponent(code)}/redeem`, { method: 'POST', body: {} }),
  reportReturn: (r: { sku: string; size: string; reason: string }) => request<void>('/returns', { method: 'POST', body: r }),

  publicProduct: (brand: string, sku: string, src = 'link') => request<{ product: Product }>(`/p/${brand}/${encodeURIComponent(sku)}?src=${src}`),
  fit: (brand: string, sku: string, src = 'link', key?: string) => request<FitResult>(`/p/${brand}/${encodeURIComponent(sku)}/fit`, { method: 'POST', body: { src, key } }),
  tried: (brand: string, sku: string, src = 'link') => request<void>(`/p/${brand}/${encodeURIComponent(sku)}/tried`, { method: 'POST', body: { src } }),
  verify: (brand: string, sku: string, size: string) => request<{ verification: Verification }>(`/p/${brand}/${encodeURIComponent(sku)}/verify`, { method: 'POST', body: { size } }),
  myVerifications: () => request<{ verifications: Verification[] }>('/me/verifications'),
  tag: (code: string) => request<{ brand: string; sku: string }>(`/t/${encodeURIComponent(code)}`),
  widgetSession: (key: string, origin: string) => request<{ brand: string; mode: string }>('/widget/session', { method: 'POST', body: { key, origin } }),
}

export const realistic = (person: Blob, garment: Blob, category: string) => {
  const f = new FormData()
  f.append('person', person, 'person.jpg')
  f.append('garment', garment, 'garment.png')
  f.append('category', category)
  return upload<{ image: string; category: string }>('/trial/realistic', f)
}

// ------------------------------------------------------------------ Phase 3: Realistic Try-On jobs + Lens

export type RealisticJob = { status: 'queued' | 'running' | 'done' | 'failed'; position: number; progress: number; eta: number; image?: string; error?: string }

export const tryon = {
  start: (person: Blob, garment: Blob, category: string, quality: 'fast' | 'full') => {
    const f = new FormData()
    f.append('person', person, 'person.jpg')
    f.append('garment', garment, 'garment.png')
    f.append('category', category)
    f.append('quality', quality)
    return upload<{ id: string; position: number }>('/trial/realistic/jobs', f)
  },
  status: (id: string) => request<RealisticJob>(`/trial/realistic/jobs/${id}`),
  /** Is the engine up? (checked before an AI picture starts by itself) */
  ready: () => request<{ ready: boolean }>('/trial/realistic/ready'),
  lens: (url: string) => request<GarmentCutout & { title: string; source: string }>('/lens', { method: 'POST', body: { url } }),
  /** Accessory Try-On: photo → type and cut-out parts with anchors. */
  accessory: (photo: Blob, kind?: string) => {
    const f = new FormData()
    f.append('photo', photo, 'accessory.jpg')
    if (kind) f.append('kind', kind)
    return upload<AccessoryCutout>('/trial/accessory', f)
  },
  lensAccessory: (url: string) => request<AccessoryCutout & { title: string; source: string }>('/lens', { method: 'POST', body: { url, as: 'accessory' } }),
}

// ------------------------------------------------------------------ Phase 4: Wardrobe & Occasions

export type Kind = 'top' | 'bottom' | 'one_piece' | 'layer' | 'footwear' | 'accessory'
export type Swatch = { name: string; hex: string; share: number }
export type WardrobeItem = {
  id: number; name: string; category: string; kind: Kind; style: string; pattern: string; colors: Swatch[]
  image: string | null; anchors: GarmentCutout['anchors'] | null; wearCount: number; lastWornAt: string | null
  autoTags: { category: string; style: string; pattern: string; colors: string[]; confidence: { category: number; pattern: number } } | null
  createdAt: string
  alternatives?: { category: string; label: string; p: number }[]
  personPhoto?: boolean
}
export type Vocabulary = {
  categories: { key: string; label: string; kind: Kind; style: string }[]
  kinds: Kind[]; patterns: string[]; styles: string[]
  colors: { name: string; hex: string; family: string }[]
  occasions: { key: string; label: string; tip: string }[]
}
export type OutfitSuggestion = { itemIds: number[]; score: number; reasons: string[]; warnings: string[] }
export type Suggestions = { outfits: OutfitSuggestion[]; missing: string[]; tip: string; occasion?: string }
export type Occasion = {
  id: number; title: string; kind: string; label: string; startsOn: string; endsOn: string | null
  theme: string[]; avoid: string[]; days: Record<string, string>; plan: Record<string, number[]>; notes: string | null; tip: string
}
export type OccasionInput = { title: string; kind: string; startsOn: string; endsOn?: string | null; theme?: string[]; avoid?: string[]; days?: Record<string, string>; notes?: string | null }
export type Packing = { days: { date: string; occasion: string; itemIds: number[]; reasons?: string[]; missing?: string[] }[]; packed: number[]; naive: number }
export type BoardPiece = { id: number; name: string; kind: Kind; category: string; colors: Swatch[]; image: string | null }
export type BoardEntry = { id: number; member: string; note: string | null; items: BoardPiece[]; look: BoardLook | null; votes: number; voters: string[]; mine: boolean; canRemove: boolean }
export type BoardLook = { id: number; name: string; photo: string | null; makeup: LookMakeup | null; hair: LookHair | null; accessories: LookAccessory[] }
export type Board = {
  token: string; title: string; kind: string; label: string; eventOn: string | null; theme: string[]; closed: boolean; isOwner: boolean
  entries: BoardEntry[]; myVotes: Record<string, number>
  harmony: { palette: { member: string; color: string; hex: string }[]; clashes: { members: string[]; why: string }[]; onTheme: string[]; offTheme: string[] }
}
export type BoardSummary = { token: string; title: string; label: string; eventOn: string | null; entries: number; isOwner: boolean; theme: string[] }

export const wardrobe = {
  vocabulary: () => request<Vocabulary>('/wardrobe/vocabulary'),
  items: () => request<{ items: WardrobeItem[] }>('/wardrobe/items'),
  add: (photo: Blob, name?: string) => {
    const f = new FormData()
    f.append('photo', photo, 'clothing.jpg')
    if (name) f.append('name', name)
    return upload<{ item: WardrobeItem }>('/wardrobe/items', f)
  },
  edit: (id: number, body: Partial<{ name: string; category: string; style: string; pattern: string; colors: string[] }>) =>
    request<{ item: WardrobeItem }>(`/wardrobe/items/${id}`, { method: 'PATCH', body }),
  remove: (id: number) => request<void>(`/wardrobe/items/${id}`, { method: 'DELETE' }),
  removePicture: (id: number) => request<{ item: WardrobeItem }>(`/wardrobe/items/${id}/image`, { method: 'DELETE' }),
  worn: (itemIds: number[], occasion: string, date?: string) => request<{ ok: true }>('/wardrobe/worn', { method: 'POST', body: { itemIds, occasion, date } }),
  insights: () => request<{ count: number; byKind: Record<string, number>; colours: Record<string, number>; idle: number[]; mostWorn: number[]; readyFor: Record<string, boolean> }>('/wardrobe/insights'),
  today: (occasion: string) => request<Suggestions>(`/outfits/today?occasion=${occasion}`),

  occasions: () => request<{ occasions: Occasion[] }>('/occasions'),
  createOccasion: (body: OccasionInput) => request<{ occasion: Occasion }>('/occasions', { method: 'POST', body }),
  updateOccasion: (id: number, body: OccasionInput) => request<{ occasion: Occasion }>(`/occasions/${id}`, { method: 'PUT', body }),
  deleteOccasion: (id: number) => request<void>(`/occasions/${id}`, { method: 'DELETE' }),
  suggestions: (id: number, date?: string) => request<Suggestions>(`/occasions/${id}/suggestions${date ? `?date=${date}` : ''}`),
  packing: (id: number, topWears = 1) => request<Packing>(`/occasions/${id}/packing?topWears=${topWears}`),
  plan: (id: number, date: string, itemIds: number[]) => request<{ occasion: Occasion }>(`/occasions/${id}/plan`, { method: 'PUT', body: { date, itemIds } }),
  wornFor: (id: number, date: string) => request<{ ok: true }>(`/occasions/${id}/worn`, { method: 'POST', body: { date } }),

  boards: () => request<{ boards: BoardSummary[] }>('/boards'),
  createBoard: (body: { title: string; kind: string; eventOn?: string | null; theme?: string[] }) => request<{ board: Board }>('/boards', { method: 'POST', body }),
  board: (token: string) => request<{ board: Board }>(`/boards/${encodeURIComponent(token)}`),
  updateBoard: (token: string, body: Partial<{ closed: boolean; theme: string[]; title: string }>) => request<{ board: Board }>(`/boards/${encodeURIComponent(token)}`, { method: 'PATCH', body }),
  deleteBoard: (token: string) => request<void>(`/boards/${encodeURIComponent(token)}`, { method: 'DELETE' }),
  addEntry: (token: string, body: { member: string; itemIds: number[]; lookId?: number; note?: string }) => request<{ board: Board }>(`/boards/${encodeURIComponent(token)}/entries`, { method: 'POST', body }),
  removeEntry: (token: string, id: number) => request<{ board: Board }>(`/boards/${encodeURIComponent(token)}/entries/${id}`, { method: 'DELETE' }),
  vote: (token: string, entryId: number, name: string, remove = false) => request<{ board: Board }>(`/boards/${encodeURIComponent(token)}/votes`, { method: 'POST', body: { entryId, name, remove } }),
}

export const KIND_LABEL: Record<Kind, string> = { top: 'Tops', bottom: 'Bottoms', one_piece: 'Sarees & dresses', layer: 'Layers', footwear: 'Footwear', accessory: 'Dupattas & stoles' }

export type AccessoryCutout = {
  kind: string; label: string; confidence: number; notes: string[]
  alternatives: { kind: string; label: string; p: number }[]
  parts: { role: import('./accessories').Role; place: string; image: string; anchors: import('./accessories').Anchors; side?: 'left' | 'right' | 'both' }[]
}

// ------------------------------------------------------------------ Phase 6: Complete Look

export type Shade = { name: string; hex: string }
export type LookHair = { shade: string; hex: string; style: 'full' | 'highlights' | 'ombre'; strength: number }
export type LookMakeup = {
  lipstick?: Shade | null; finish: 'matte' | 'satin' | 'gloss'; kajal: boolean; liner: 'none' | 'thin' | 'winged'
  shadow?: Shade | null; blush?: Shade | null; bindi?: Shade | null; intensity: number
}
export type LookAccessory = { id: string; name: string; kind: string }
export type FaceShape = 'oval' | 'round' | 'square' | 'heart' | 'oblong' | 'diamond'
export type FaceTips = { shape: FaceShape; about: string; frames: string[]; earrings: string[]; hair: string[] }
export type Ratios = { length: number; forehead: number; jaw: number; chin: number }
export type Analysis = {
  tone: number; toneHex: string; nearTones: number[]; skinHex: string; skinL: number; depth: 'light' | 'medium' | 'deep'
  faceShape: FaceShape; shapeScores: [FaceShape, number][]; ratios: Ratios; yaw: number; notes: string[]; credit: string
  light: { used: boolean; cast: string; why?: string }; faceTips: FaceTips; faceBox: [number, number, number, number]
}
export type QuizQuestion = { key: string; question: string; options: { value: string; label: string; lean: string }[] }
export type LookBasics = { tones: { tone: number; hex: string }[]; credit: string; quiz: QuizQuestion[]; shapes: FaceShape[]; occasions: { key: string; label: string }[] }
export type Palette = {
  clothes: Shade[]; avoid: Shade[]; lipsticks: Shade[]; hair: Shade[]; metal: string; why: string
}
export type StyleProfile = Palette & {
  tone: number; toneHex: string; toneEstimate: number | null; depth: string; undertone: 'warm' | 'neutral' | 'cool'
  answers: Record<string, string> | null; faceShape: FaceShape | null; ratios: Ratios | null; faceTips?: FaceTips; updatedAt: string
}
export type LookSuggestion = {
  occasion: string; label: string; personal: boolean; outfit: Shade[]; metal: string; accessories: string[]; hair: Shade[]; reasons: string[]
  makeup: { lipstick: Shade & { finish: LookMakeup['finish'] }; eyes: string; kajal: boolean; liner: LookMakeup['liner']; shadow: Shade | null; blush: Shade; bindi: boolean }
}
export type SavedLook = {
  id: number; name: string; occasion: string | null; occasionLabel: string | null; itemIds: number[]; accessories: LookAccessory[]
  hair: LookHair | null; makeup: LookMakeup | null; photo: string | null; createdAt: string
}
export type LookInput = { name: string; occasion?: string | null; itemIds?: number[]; accessories?: LookAccessory[]; hair?: LookHair | null; makeup?: LookMakeup | null; photo?: string }

export const looks = {
  basics: () => request<LookBasics>('/looks/basics'),
  analyse: (photo: Blob) => { const f = new FormData(); f.append('photo', photo, 'face.jpg'); return upload<Analysis>('/looks/analyse', f) },
  colours: (body: { tone: number; undertone?: string; answers?: Record<string, string> }) =>
    request<Palette & { tone: number; depth: string; undertone: string }>('/looks/colours', { method: 'POST', body }),
  profile: () => request<{ profile: StyleProfile | null }>('/looks/profile'),
  saveProfile: (body: { tone: number; toneEstimate?: number | null; answers?: Record<string, string>; undertone?: string; faceShape?: FaceShape | null; ratios?: Ratios | null }) =>
    request<{ profile: StyleProfile }>('/looks/profile', { method: 'PUT', body }),
  deleteProfile: () => request<void>('/looks/profile', { method: 'DELETE' }),
  suggest: (body: { occasion: string; colors?: string[]; itemIds?: number[]; tone?: number; undertone?: string }) =>
    request<LookSuggestion>('/looks/suggest', { method: 'POST', body }),
  saved: () => request<{ looks: SavedLook[] }>('/looks/saved'),
  save: (body: LookInput) => request<{ look: SavedLook }>('/looks/saved', { method: 'POST', body }),
  rename: (id: number, body: { name?: string; occasion?: string | null }) => request<{ look: SavedLook }>(`/looks/saved/${id}`, { method: 'PATCH', body }),
  remove: (id: number) => request<void>(`/looks/saved/${id}`, { method: 'DELETE' }),
  removePhoto: (id: number) => request<{ look: SavedLook }>(`/looks/saved/${id}/photo`, { method: 'DELETE' }),
}

// ---------------------------------------------------------------- Phase 7: Design Studio

export type TemplateKey = 'kurta' | 'kurti' | 'blouse' | 'shirt' | 'dress'
export type Neckline = 'round' | 'v' | 'boat' | 'square' | 'sweetheart' | 'mandarin' | 'collar' | 'keyhole'
export type PrintKind = 'none' | 'stripes' | 'checks' | 'polka' | 'buta' | 'paisley' | 'ikat' | 'floral'
export type Fabric = 'cotton' | 'linen' | 'silk' | 'rayon' | 'georgette' | 'chanderi'
export type Silhouette = 'straight' | 'a_line' | 'flared' | 'fitted'
/** Body-independent: hem `level` on the body (−1 under the bust … 5 ankle), `sleeve` a fraction of your sleeve length. */
export type DesignParams = {
  template: TemplateKey; neckline: Neckline; neckDepth: number; backDepth: number
  sleeve: number; sleeveStyle: 'straight' | 'puff' | 'bell'; level: number
  fit: 'slim' | 'regular' | 'relaxed'; silhouette: Silhouette; slits: boolean; fabric: Fabric; color: string
  print: { kind: PrintKind; color: string; scale: number }
  border: { on: boolean; color: string; width: number }
}
export type Design = {
  id: number; name: string; params: DesignParams; template: TemplateKey; summary: string; thumb: string | null
  published: boolean; publishedAt: string | null; votes: number; voted: boolean; remixOf: number | null; remixOfName: string | null
  createdAt: string; updatedAt: string; author?: string; mine?: boolean; hidden?: boolean; rising?: number; remixes?: number
  bought?: boolean; forSale?: { listingId: number; priceInr: number; note: string | null } | null
}
export type DesignOptions = {
  templates: { key: TemplateKey; label: string; levels: [number, number]; level: number; neckline: Neckline; sleeve: number; silhouettes: Silhouette[]; slits: boolean }[]
  necklines: { key: Neckline; label: string; depth: number }[]
  sleeves: { key: string; label: string; value: number }[]
  sleeveStyles: { key: DesignParams['sleeveStyle']; label: string }[]
  fits: { key: DesignParams['fit']; label: string }[]
  silhouettes: { key: Silhouette; label: string }[]
  fabrics: { key: Fabric; label: string; sheen: number; stiffness: number }[]
  prints: { key: PrintKind; label: string }[]
  levels: { value: number; label: string }[]
  colours: { name: string; hex: string }[]
}
export type SpecRow = { key: string; label: string; tamil: string | null; body: number | null; ease: number | null; value: number; estimated: boolean }
export type DesignSpec = {
  design: Design
  spec: { measurements: SpecRow[]; fabric: { width: number; metres: number }[]; notes: string[]; seamAllowance: number; hemAllowance: number }
  body: { source: 'mine' | 'standard'; measuredAt: string | null; filled: string[]; values: Record<string, number> }
  for: string
}
export type Described = { params: Partial<Omit<DesignParams, 'print' | 'border'>> & { print?: Partial<DesignParams['print']>; border?: Partial<DesignParams['border']> }; understood: string[]; notUnderstood: string[] }
export type BrandTrends = {
  since: string; designs: number; votes: number
  breakdown: Record<'template' | 'neckline' | 'sleeve' | 'colour' | 'print' | 'fabric' | 'silhouette', { name: string; share: number; count: number }[]>
  rising: Design[]
}

export const designs = {
  options: () => request<DesignOptions>('/designs/options'),
  describe: (text: string) => request<Described>('/designs/describe', { method: 'POST', body: { text } }),
  list: () => request<{ designs: Design[] }>('/designs'),
  get: (id: number) => request<{ design: Design }>(`/designs/${id}`),
  create: (name: string, params: Partial<DesignParams>) => request<{ design: Design }>('/designs', { method: 'POST', body: { name, params } }),
  update: (id: number, body: { name?: string; params?: Partial<DesignParams> }) => request<{ design: Design }>(`/designs/${id}`, { method: 'PATCH', body }),
  remove: (id: number) => request<void>(`/designs/${id}`, { method: 'DELETE' }),
  thumb: (id: number, png: Blob) => { const f = new FormData(); f.append('thumb', png, 'front.png'); return upload<{ design: Design }>(`/designs/${id}/thumb`, f, 'PUT') },
  spec: (id: number, standard = false) => request<DesignSpec>(`/designs/${id}/spec${standard ? '?standard=1' : ''}`),
  publish: (id: number) => request<{ design: Design }>(`/designs/${id}/publish`, { method: 'POST' }),
  unpublish: (id: number) => request<{ design: Design }>(`/designs/${id}/unpublish`, { method: 'POST' }),
  trends: (sort: 'rising' | 'top' | 'new' = 'rising', template?: TemplateKey, offset = 0) =>
    request<{ designs: Design[]; total: number; sort: string }>(`/trends?sort=${sort}${template ? `&template=${template}` : ''}&offset=${offset}`),
  trend: (id: number) => request<{ design: Design }>(`/trends/${id}`),
  vote: (id: number) => request<{ votes: number; voted: boolean }>(`/trends/${id}/vote`, { method: 'POST' }),
  unvote: (id: number) => request<{ votes: number; voted: boolean }>(`/trends/${id}/vote`, { method: 'DELETE' }),
  remix: (id: number) => request<{ design: Design }>(`/trends/${id}/remix`, { method: 'POST' }),
  report: (id: number, reason: 'offensive' | 'copied' | 'spam' | 'other') => request<{ reported: boolean; hidden: boolean }>(`/trends/${id}/report`, { method: 'POST', body: { reason } }),
  brandTrends: () => request<BrandTrends>('/brand/trends'),
}

// ---------------------------------------------------------------- Phase 8: Tailor & Maker Network

export type ServiceKey = 'alteration' | 'blouse' | 'kurta' | 'kurti' | 'shirt' | 'dress' | 'fall_pico'
export type OrderStatus = 'requested' | 'accepted' | 'declined' | 'cutting' | 'trial' | 'ready' | 'delivered' | 'cancelled'
export type Tailor = {
  slug: string; name: string; about: string | null; area: string; city: string; pincode: string; lat: number; lng: number
  services: { key: ServiceKey; label: string; fromInr: number }[]; turnaroundDays: number; homeVisit: boolean; womenRun: boolean
  languages: { code: string; label: string }[]; accepting: boolean; rating: number | null; ratings: number
  distanceKm?: number; phone?: string; address?: string
}
export type TailorInput = {
  name: string; about?: string | null; phone: string; address: string; area: string; city: string; pincode: string; lat: number; lng: number
  services: Partial<Record<ServiceKey, number>>; turnaroundDays: number; homeVisit: boolean; womenRun: boolean; languages: string[]; accepting: boolean
}
export type TailorOptions = {
  services: { key: ServiceKey; label: string }[]; stitchable: ServiceKey[]
  languages: { code: string; label: string }[]; statuses: { key: OrderStatus; label: string }[]
}
export type TailorSearch = {
  where: { source: 'location' | 'pincode' | 'pincode_only'; pincode?: string; area?: string; district?: string; lat?: number; lng?: number }
  radiusKm: number | null; tailors: Tailor[]
}
export type Order = {
  code: string; kind: 'alteration' | 'stitching'; service: ServiceKey; serviceLabel: string; status: OrderStatus; statusLabel: string
  design: { id: number | null; name: string; params: DesignParams; summary: string } | null
  garment: string | null; work: string | null; notes: string | null; handover: 'drop_off' | 'home_visit'
  quoteInr: number | null; dueDate: string | null; rating: number | null; review: string | null
  createdAt: string; updatedAt: string; closed: boolean; measurementsShared: boolean; measurementsWiped: boolean
  measurements: Partial<Record<MeasureKey, number>> | null; moves: OrderStatus[]
  tailor?: Tailor; customer?: string; canRate?: boolean
  events?: { status: OrderStatus; label: string; note: string | null; byTailor: boolean; at: string }[]
  messages?: { id: number; fromTailor: boolean; mine: boolean; body: string; at: string }[]
}
export type BookInput = {
  tailor: string; service: ServiceKey; designId?: number | null; garment?: string; work?: string; notes?: string
  handover: 'drop_off' | 'home_visit'; shareMeasurements: boolean
}

export const tailors = {
  options: () => request<TailorOptions>('/tailors/options'),
  search: (q: { lat?: number; lng?: number; pincode?: string; radius?: number; service?: ServiceKey | ''; women?: boolean; home?: boolean }) => {
    const p = new URLSearchParams()
    if (q.lat != null && q.lng != null) { p.set('lat', String(q.lat)); p.set('lng', String(q.lng)) }
    if (q.pincode) p.set('pincode', q.pincode)
    if (q.radius) p.set('radius', String(q.radius))
    if (q.service) p.set('service', q.service)
    if (q.women) p.set('women', '1')
    if (q.home) p.set('home', '1')
    return request<TailorSearch>(`/tailors?${p}`)
  },
  get: (slug: string) => request<{ tailor: Tailor; reviews: { rating: number; review: string | null; at: string; service: string; by: string }[] }>(`/tailors/${slug}`),
  pincode: (pin: string) => request<{ pincode: string; areas: string[]; district: string; state: string; lat: number | null; lng: number | null }>(`/pincodes/${pin}`),
  myShop: () => request<{ tailor: Tailor }>('/tailor/me'),
  createShop: (b: TailorInput) => request<{ tailor: Tailor }>('/tailor/me', { method: 'POST', body: b }),
  updateShop: (b: Partial<TailorInput>) => request<{ tailor: Tailor }>('/tailor/me', { method: 'PATCH', body: b }),
  shopOrders: (status: 'open' | 'closed' | '' = '') => request<{ orders: Order[]; counts: Partial<Record<OrderStatus, number>> }>(`/tailor/orders${status ? `?status=${status}` : ''}`),
  book: (b: BookInput) => request<{ order: Order }>('/orders', { method: 'POST', body: b }),
  myOrders: () => request<{ orders: Order[] }>('/orders'),
  order: (code: string) => request<{ order: Order; asTailor: boolean }>(`/orders/${code}`),
  move: (code: string, b: { status: OrderStatus; note?: string; quoteInr?: number; dueDate?: string }) => request<{ order: Order }>(`/orders/${code}/status`, { method: 'POST', body: b }),
  message: (code: string, body: string) => request<{ order: Order }>(`/orders/${code}/messages`, { method: 'POST', body: { body } }),
  rate: (code: string, rating: number, review: string) => request<{ order: Order }>(`/orders/${code}/rating`, { method: 'POST', body: { rating, review } }),
  spec: (code: string) => request<{ spec: DesignSpec['spec']; design: { name: string; params: DesignParams }; filled: string[]; for: string; code: string }>(`/orders/${code}/spec`),
}

export type SizeLabel = 'XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL'
export type DesignBrief = { id: number; name: string; template: TemplateKey; params: DesignParams; summary: string; thumb: string | null }
export type ProductionRequest = {
  id: number; design: DesignBrief; brand: { name: string; city: string | null; slug: string }; designer: string; designerEmail?: string
  quantity: number; sizes: Partial<Record<SizeLabel, number>>; offerInr: number; message: string | null
  status: 'sent' | 'accepted' | 'declined' | 'withdrawn'; reply: string | null; createdAt: string; respondedAt: string | null
}
export type ListingRequest = {
  id: number; listingId: number; design: { id: number; name: string; template: TemplateKey; params: DesignParams }; priceInr: number
  message: string | null; status: 'requested' | 'awaiting_payment' | 'completed' | 'declined' | 'cancelled'; sellerNote: string | null
  copyId: number | null; createdAt: string; updatedAt: string; buyer?: string; designer?: string
}
export type Listing = {
  id: number; priceInr: number; note: string | null; active: boolean; design: DesignBrief; designer: string; votes: number; mine: boolean
  createdAt: string; myRequest: ListingRequest | null
}

export const makers = {
  request: (designId: number, b: { sizes: Partial<Record<SizeLabel, number>>; offerInr: number; message?: string }) =>
    request<{ request: ProductionRequest }>(`/trends/${designId}/production-requests`, { method: 'POST', body: b }),
  requests: (role: 'designer' | 'brand') => request<{ requests: ProductionRequest[] }>(`/production-requests?role=${role}`),
  respond: (id: number, action: 'accept' | 'decline' | 'withdraw', reply?: string) =>
    request<{ request: ProductionRequest }>(`/production-requests/${id}/${action}`, { method: 'POST', body: { reply: reply ?? '' } }),
  spec: (id: number) => request<{ design: DesignBrief; brand: string; designer: string; sizes: { label: SizeLabel; pieces: number; body: Record<string, number>; spec: DesignSpec['spec'] }[] }>(`/production-requests/${id}/spec`),
  inProduction: (designId: number) => request<{ brands: string[] }>(`/designs/${designId}/production`),
  list: (designId: number, priceInr: number, note?: string) => request<{ listing: Listing }>(`/designs/${designId}/listing`, { method: 'PUT', body: { priceInr, note: note ?? '' } }),
  unlist: (designId: number) => request<void>(`/designs/${designId}/listing`, { method: 'DELETE' }),
  shop: (template?: TemplateKey) => request<{ listings: Listing[] }>(`/shop${template ? `?template=${template}` : ''}`),
  ask: (listingId: number, message: string) => request<{ request: ListingRequest }>(`/shop/${listingId}/requests`, { method: 'POST', body: { message } }),
  shopRequests: (role: 'seller' | 'buyer') => request<{ requests: ListingRequest[] }>(`/shop/requests?role=${role}`),
  answer: (id: number, action: 'payment' | 'paid' | 'decline' | 'cancel', note?: string) =>
    request<{ request: ListingRequest }>(`/shop/requests/${id}/${action}`, { method: 'POST', body: { note: note ?? '' } }),
}

export type BulkField = { key: 'chest' | 'waist' | 'hip' | 'shoulder' | 'sleeve' | 'inseam'; label: string }
export type BulkGroup = {
  id: number; code: string; name: string; organisation: string; category: string; categoryLabel: string; style: string
  chartSource: 'standard' | 'custom' | 'product'; sizes: string[]; refLabel: string | null; closed: boolean
  required: BulkField[]; optional: BulkField[]; createdAt: string; members?: number; chart?: ({ label: string } & Partial<Record<BulkField['key'], number>>)[]
}
export type BulkMember = {
  id: number; name: string; ref: string | null; size: string; verdict: 'green' | 'amber' | 'red'; alteration: string | null
  source: 'profile' | 'typed'; shared: boolean; at: string; measurements?: Partial<Record<BulkField['key'], number>>
}

export const bulk = {
  list: () => request<{ groups: BulkGroup[]; categories: { key: string; label: string }[] }>('/bulk'),
  standardChart: (category: string, style = 'regular') => request<{ chart: NonNullable<BulkGroup['chart']>; fields: (BulkField & { required: boolean })[] }>(`/bulk/charts/standard?category=${category}&style=${style}`),
  create: (b: { name: string; organisation: string; category: string; style?: string; refLabel?: string; chartSource: BulkGroup['chartSource']; chart?: BulkGroup['chart']; productId?: number }) =>
    request<{ group: BulkGroup }>('/bulk', { method: 'POST', body: b }),
  get: (id: number) => request<{ group: BulkGroup; sizeCounts: { size: string; count: number }[]; needsFix: number; members: BulkMember[] }>(`/bulk/${id}`),
  update: (id: number, b: { closed?: boolean; name?: string }) => request<{ group: BulkGroup }>(`/bulk/${id}`, { method: 'PATCH', body: b }),
  remove: (id: number) => request<void>(`/bulk/${id}`, { method: 'DELETE' }),
  removeMember: (id: number, mid: number) => request<void>(`/bulk/${id}/members/${mid}`, { method: 'DELETE' }),
  csvUrl: (id: number) => `/api/v1/bulk/${id}/csv`,
  open: (code: string) => request<{ group: BulkGroup; signedIn: boolean; me: BulkMember | null; hasMeasurements: boolean; name?: string }>(`/fit/${code}`),
  join: (code: string, b: { name?: string; ref?: string; measurements?: Partial<Record<BulkField['key'], number | string>>; useProfile?: boolean; shareMeasurements: boolean }) =>
    request<{ me: BulkMember; zones: { zone: string; status: 'snug' | 'ideal' | 'relaxed'; ease: number }[] }>(`/fit/${code}`, { method: 'POST', body: b }),
  leave: (code: string) => request<void>(`/fit/${code}/me`, { method: 'DELETE' }),
}

// ------------------------------------------------------------------ Phase 9: Fit ID

export type FitIdScope = 'size' | 'measurements' | 'profile'
export type FitIdRequest = {
  client: { name: string; brand: string; city: string | null; site: string | null }
  scopes: { key: FitIdScope; label: string; granted: boolean }[]
  alreadyAllowed: boolean
  hasMeasurements: boolean
}
export type FitIdStore = { id: number; brand: string; app: string; scopes: { key: FitIdScope; label: string }[]; since: string; active: boolean; lastUsed: string | null }
export type FitIdAccess = { brand: string; scope: FitIdScope; what: string; detail: string | null; at: string }
export type FitIdClient = {
  id: number; clientId: string; name: string; kind: 'public' | 'server'; origins: string[]; redirectUris: string[]
  scopes: FitIdScope[]; createdAt: string; revoked: boolean; connected: number
}

export const fitid = {
  /** `query` is the store's OAuth query string, passed through unchanged. */
  request: (query: string) => request<FitIdRequest>(`/oauth/authorize?${query}`),
  decide: (query: string, allow: boolean) => request<{ redirect: string }>(`/oauth/authorize?${query}`, { method: 'POST', body: { allow } }),
  codeOrigins: (code: string) => request<{ origins: string[]; store: string }>(`/oauth/code-origins?code=${encodeURIComponent(code)}`),
  mine: () => request<{ stores: FitIdStore[]; log: FitIdAccess[] }>('/me/fitid'),
  withdraw: (id: number) => request<void>(`/me/fitid/${id}`, { method: 'DELETE' }),
  clients: () => request<{ clients: FitIdClient[]; scopes: { key: FitIdScope; label: string }[]; callback: string }>('/brand/fitid'),
  createClient: (b: { name: string; kind: 'public' | 'server'; origins: string[]; redirectUris: string[]; scopes: FitIdScope[] }) =>
    request<{ client: FitIdClient; clientSecret: string | null }>('/brand/fitid', { method: 'POST', body: b }),
  revokeClient: (id: number) => request<void>(`/brand/fitid/${id}`, { method: 'DELETE' }),
}

export type SizeReportGroup = {
  sizesOf: 'women' | 'men'; label: string; region: string | null; regionLabel: string; people: number
  sizes: { size: string; share: number }[]; median: Partial<Record<'chest' | 'waist' | 'hip' | 'height', number>>
}
export type SizeReportOptIn = { region: string; sizesOf: 'women' | 'men'; ageBand: string | null; since: string }
export type BrandSizeReport = {
  enough: boolean; minGroup: number; chartsPerMonth: number; epsilon: number; month: string; people?: number; chartsUsed?: number
  products: ({ sku: string; name: string; analysed: true; goodFit: number; tooBigForChart: number; tooSmallForChart: number } | { sku: string; name: string; analysed: false })[]
}

export const sizeReport = {
  get: () => request<{ groups: SizeReportGroup[]; minGroup: number; minMedian: number; epsilon: number; month: string; standardSizes: { size: string; chest: number; waist: number; hip: number }[] }>('/size-report'),
  mine: () => request<{ optIn: SizeReportOptIn | null; regions: Record<string, string>; sizesOf: Record<string, string>; ageBands: string[] }>('/me/size-report'),
  join: (b: { region: string; sizesOf: string; ageBand?: string | null }) => request<{ optIn: SizeReportOptIn }>('/me/size-report', { method: 'PUT', body: b }),
  leave: () => request<void>('/me/size-report', { method: 'DELETE' }),
  brand: (sizesOf?: string) => request<BrandSizeReport>(`/brand/size-report${sizesOf ? `?sizesOf=${sizesOf}` : ''}`),
}

// ------------------------------------------------------------------ Phase 11 · plans, billing, invoices

export type PlanCode = 'free' | 'starter' | 'growth'
export type PlanFeature = 'widget' | 'fitid' | 'insights' | 'size_report' | 'plugins'
export type PlanState = 'paused' | 'comp' | 'active' | 'past_due' | 'cancelling' | 'trial' | 'free'
export type BillingPlan = { code: PlanCode; name: string; price: number; priceWithGst: number; checks: number; features: PlanFeature[] }
export type InvoiceRow = { number: string; issuedAt: string; total: number; plan: PlanCode }
export type Billing = {
  plan: PlanCode; state: PlanState; until: string | null; trialEndsAt: string; chosenPlan: PlanCode | null
  subscription: 'none' | 'pending' | 'authorized' | 'active' | 'past_due' | 'cancelled'
  scheduledPlan: PlanCode | null; cancelAtPeriodEnd: boolean; paymentUrl: string | null; pauseReason: string | null
  usage: { used: number; limit: number; from: string; to: string; over: boolean }
  features: PlanFeature[]; plans: BillingPlan[]; gstRate: number; payments: boolean
  details: { legalName: string | null; gstin: string | null; stateCode: string | null; address: string | null }
  states: { code: string; name: string }[]; invoices: InvoiceRow[]
}
export type Party = { name: string; address: string | null; gstin: string | null; stateCode: string | null; state: string }
export type Invoice = {
  number: string; title: string; issuedAt: string; description: string; plan: PlanCode
  periodStart: string | null; periodEnd: string | null
  taxable: number; cgst: number; sgst: number; igst: number; total: number; gstRate: number; sac: string | null
  placeOfSupply: { code: string | null; name: string }; seller: Party; buyer: Party; paymentRef: string | null; totalInWords: string
}

export const billing = {
  get: () => request<Billing>('/brand/billing'),
  details: (b: { legalName: string; gstin: string; stateCode: string; address: string }) =>
    request<Billing>('/brand/billing/details', { method: 'PUT', body: b }),
  subscribe: (plan: PlanCode) => request<Billing & { url?: string; changeOn?: string }>('/brand/billing/subscribe', { method: 'POST', body: { plan } }),
  cancel: () => request<Billing>('/brand/billing/cancel', { method: 'POST' }),
  invoice: (number: string) => request<{ invoice: Invoice }>(`/brand/invoices/${number}`),
  devPay: (sid: string, outcome: 'paid' | 'fail' | 'cancel') =>
    request<Billing & { result: string }>(`/dev/razorpay/${encodeURIComponent(sid)}/${outcome}`, { method: 'POST' }),
}

/** ₹2,358.82 from paise, Indian digit grouping. */
export const inr = (paise: number, decimals = true) =>
  '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: decimals ? 2 : 0 })

// ------------------------------------------------------------------ Phase 11 · admin console (staff only)

export type AdminOverview = {
  users: { total: number; new7: number; new30: number; measured: number }
  brands: { total: number; active30: number; paying: number; trials: number; pastDue: number; paused: number }
  money: { mrr: number; thisMonth: number; thisMonthWithGst: number; failedPayments30: number }
  sizeChecks30: number; moderation: { openReports: number }; sizeReport: { optedIn: number }
  photoJobs: { capacity: number; running: number; waiting: number; busy: number }; payments: boolean
  growth: { newDemos: number; demos30: number; referred: number; refundsOwed: number }
}
export type AdminBrand = {
  id: number; name: string; slug: string; city: string | null; createdAt: string; owner: string | null
  plan: PlanCode; state: PlanState; until: string | null; subscription: string; chosenPlan: PlanCode; paused: boolean; pauseReason: string | null
}
export type AdminBrandDetail = AdminBrand & {
  usage: { used: number; limit: number; from: string; to: string }
  billing: { legalName: string | null; gstin: string | null; state: string; address: string | null; trialEndsAt: string; compUntil: string | null; compPlan: string | null; razorpay: string | null; periodEnd: string | null }
  invoices: InvoiceRow[]; events: { kind: string; at: string; amount: number | null }[]
  referral: { code: string | null; referredBy: string | null; brought: number; rewards: { id: number; brand: string; kind: string; days: number; at: string; settled: boolean }[] }
}
export type AdminPlan = { code: PlanCode; name: string; priceInr: number; checks: number; features: PlanFeature[]; active: boolean }
export type AdminModeration = {
  designs: { id: number; name: string; hidden: boolean; published: boolean; reports: number; lastReport: string; reasons: string[] }[]
  tailors: { id: number; name: string; slug: string; city: string; hidden: boolean; createdAt: string }[]
  listings: { id: number; design: string; designId: number; priceInr: number; hidden: boolean; active: boolean }[]
}
export type AdminAccount = {
  id: number; name: string; email: string; createdAt: string; privacyAcceptedAt: string; isAdmin: boolean
  has: { measurements: boolean; wardrobeItems: number; designs: number; orders: number; sizeReport: boolean }
  brand: { id: number; name: string } | null; tailor: { id: number; name: string; hidden: boolean } | null
}
export type AdminAction = { at: string; admin: string; action: string; target: string | null; detail: string | null }

export const admin = {
  overview: () => request<AdminOverview>('/admin/overview'),
  brands: (q = '', state = '') => request<{ brands: AdminBrand[] }>(`/admin/brands?q=${encodeURIComponent(q)}&state=${state}`),
  brand: (id: number) => request<{ brand: AdminBrandDetail }>(`/admin/brands/${id}`),
  trial: (id: number, days: number, note: string) => request<{ brand: AdminBrandDetail }>(`/admin/brands/${id}/trial`, { method: 'POST', body: { days, note } }),
  credit: (id: number, days: number, plan: PlanCode, note: string) => request<{ brand: AdminBrandDetail }>(`/admin/brands/${id}/credit`, { method: 'POST', body: { days, plan, note } }),
  pause: (id: number, paused: boolean, reason: string) => request<{ brand: AdminBrandDetail }>(`/admin/brands/${id}/pause`, { method: 'POST', body: { paused, reason } }),
  plans: () => request<{ plans: AdminPlan[] }>('/admin/plans'),
  savePlan: (code: PlanCode, b: { name: string; priceInr: number; checks: number; active: boolean }) => request<{ plans: AdminPlan[] }>(`/admin/plans/${code}`, { method: 'PUT', body: b }),
  invoices: () => request<{ invoices: { number: string; brand: string; issuedAt: string; taxable: number; gst: number; total: number }[] }>('/admin/invoices'),
  moderation: () => request<AdminModeration>('/admin/moderation'),
  moderate: (kind: 'design' | 'tailor' | 'listing', id: number, hidden: boolean, note = '') => request<AdminModeration>(`/admin/moderation/${kind}/${id}`, { method: 'POST', body: { hidden, note } }),
  lookup: (email: string) => request<{ account: AdminAccount | null }>(`/admin/support?email=${encodeURIComponent(email)}`),
  signOut: (id: number) => request<{ account: AdminAccount }>(`/admin/support/${id}/sign-out`, { method: 'POST' }),
  resetEmail: (id: number) => request<{ ok: boolean }>(`/admin/support/${id}/reset-email`, { method: 'POST' }),
  audit: () => request<{ actions: AdminAction[] }>('/admin/audit'),
}

// ------------------------------------------------------------------ Phase 12 · winning brands

export type PublicPlans = { plans: BillingPlan[]; gstRate: number; trialDays: number; referredTrialDays: number }
export type DemoRequestIn = {
  name: string; email: string; phone?: string; company: string; city?: string; website?: string
  catalogue?: '<50' | '50-500' | '500+' | ''; sells?: 'online' | 'shop' | 'both' | ''; message?: string; ref?: string; nickname?: string
}
export type SetupStep = { key: string; done: boolean; title: string; detail: string; tab: string }
export type Referrals = {
  code: string; link: string; trialDays: number; rewardDays: number; perYear: number
  joined: { name: string; joinedAt: string; paying: boolean }[]
  rewards: { brand: string; kind: 'free_time' | 'refund'; days: number; at: string; settled: boolean }[]
}
export type AdminDemo = {
  id: number; name: string; email: string; phone: string | null; company: string; city: string | null; website: string | null
  catalogue: string | null; sells: string | null; message: string | null; ref: string | null
  status: 'new' | 'contacted' | 'won' | 'lost'; note: string | null; handledBy: string | null; createdAt: string
}
export type AdminReward = {
  id: number; referrer: string | null; referrerId: number | null; brand: string; kind: 'free_time' | 'refund'; days: number
  at: string; settled: boolean; settledBy: string | null; settledAt: string | null
}

export const growth = {
  plans: () => request<PublicPlans>('/plans'),
  bookDemo: (b: DemoRequestIn) => request<{ ok: boolean; message: string }>('/demo-requests', { method: 'POST', body: b }),
  invite: (code: string) => request<{ brand: string; trialDays: number }>(`/referrals/${encodeURIComponent(code)}`),
  referrals: () => request<Referrals>('/brand/referrals'),
  setup: () => request<{ steps: SetupStep[]; done: number; total: number; dismissed: boolean }>('/brand/setup'),
  dismissSetup: (show = false) => request<{ steps: SetupStep[]; done: number; total: number; dismissed: boolean }>('/brand/setup/dismiss', { method: 'POST', body: { show } }),
  adminDemos: (status = '') => request<{ demos: AdminDemo[] }>(`/admin/demos${status ? `?status=${status}` : ''}`),
  updateDemo: (id: number, status: AdminDemo['status'], note = '') => request<{ demo: AdminDemo }>(`/admin/demos/${id}`, { method: 'POST', body: { status, note } }),
  adminRewards: () => request<{ rewards: AdminReward[] }>('/admin/rewards'),
  settleReward: (id: number) => request<{ rewards: AdminReward[] }>(`/admin/rewards/${id}/settle`, { method: 'POST' }),
}

// ---------------------------------------------------------------- Phase 13: brand results

export type ReturnsCompare = {
  sizedItems: number; sizedReturned: number; otherItems: number; otherReturned: number
  sizedRate: number | null; otherRate: number | null; enough: boolean; minEachSide: number
  verdict: 'not_enough' | 'fewer' | 'unclear' | 'more'
  avoided?: number; avoidedLow?: number; avoidedHigh?: number; savedInr?: number; savedLowInr?: number
  rateDiff?: number; rateDiffLow?: number; rateDiffHigh?: number
}
export type MissingSize = { sku: string; name: string; above: number; below: number; between: number; total: number; largest: string | null; smallest: string | null }
export type MonthResults = {
  month: string; label: string; checks: number; pageChecks: number; shoppers: number; views: number; checkRate: number | null
  qrScans: number; tryOns: number
  fits: { green: number; amber: number; none: number; unknown: number }
  missing: MissingSize[]
  sales: { orders: number; items: number; revenuePaise: number; sizedOrders: number; sizedItems: number; sizedRevenuePaise: number
    sizedShare: number | null; boughtSuggested: number; boughtSuggestedShare: number | null }
  returns: ReturnsCompare; returnsStillOpen: boolean
  verified: { issued: number; exchanges: number }; returnCostInr: number
}
export type TrendPoint = { month: string; label: string; checks: number; items: number; sizedItems: number }
export type ResultsPage = {
  results: MonthResults; previous: MonthResults; months: string[]; trend: TrendPoint[]
  settings: { returnCostInr: number; monthlyEmail: boolean }; hasSales: boolean
}
export type SalesImport = { format: 'shopify' | 'simple'; orders: number; lines: number; matched: number; sizedLines: number; cancelled: number; skipped: string[] }

export const results = {
  get: (month = '') => request<ResultsPage>(`/brand/results${month ? `?month=${month}` : ''}`),
  settings: (b: { returnCostInr?: number; monthlyEmail?: boolean }) =>
    request<{ settings: ResultsPage['settings'] }>('/brand/results/settings', { method: 'PUT', body: b }),
  importSales: (file: Blob, name = 'orders.csv') => { const f = new FormData(); f.append('file', file, name); return upload<SalesImport>('/brand/sales/import', f) },
}

// ---------------------------------------------------------------- Phase 20: Shopify connection

export type ShopifyStatus = {
  available: boolean; simulated: boolean; connected: boolean; status?: 'active' | 'uninstalled'; shop?: string
  connectedAt?: string | null; lastEventAt?: string | null; lastSyncAt?: string | null; ordersSeen?: number; problem?: string | null
}
export type ShopifySync = { orders: number; saved: number; cancelled: number; lines: number; matched: number; skipped: string[]; complete: boolean }
export type ShopifyEventKind = 'order' | 'refund' | 'return' | 'cancel'

export const shopify = {
  get: () => request<ShopifyStatus>('/brand/shopify'),
  connect: (shop: string) => request<{ url: string }>('/brand/shopify/connect', { method: 'POST', body: { shop } }),
  sync: () => request<ShopifyStatus & { result: ShopifySync }>('/brand/shopify/sync', { method: 'POST' }),
  disconnect: () => request<ShopifyStatus>('/brand/shopify', { method: 'DELETE' }),
  /** development only: the pretend Shopify's Allow button */
  devApprove: (query: string) => request<{ next: string }>(`/dev/shopify/approve?${query}`),
  /** development only: make something happen in the pretend shop */
  devEvent: (b: { kind: ShopifyEventKind; sized?: boolean; fit?: 'small' | 'large' | 'other' }) =>
    request<ShopifyStatus & { topic: string; result: string }>('/dev/shopify/event', { method: 'POST', body: b }),
}

// ---------------------------------------------------------------- Phase 24: shop feed status

export type ShopFeedWarning = 'failing' | 'old_plugin' | 'quiet' | 'test_key'
export interface ShopFeed {
  source: 'woocommerce' | 'shopify' | 'api'
  version: string | null
  latest: string | null
  site: string | null
  keyMode: 'test' | 'live' | null
  status: 'checked' | 'arriving' | 'quiet' | 'failing'
  warnings: ShopFeedWarning[]
  firstSeenAt: string
  lastSeenAt: string
  lastOrderAt: string | null
  lastOrderRef: string | null
  lastCheckAt: string | null
  messages: number
  errors: number
  lastError: string | null
  lastErrorAt: string | null
  ordersLast7: number
  returnsLast7: number
}

export const shopFeeds = {
  list: () => request<{ feeds: ShopFeed[]; latest: Record<string, string> }>('/brand/shop-feeds'),
}

// ---------------------------------------------------------------- Phase 25: Place mode (true-size 3D and AR)

export type PlaceKind = 'sofa' | 'chair' | 'bed' | 'table' | 'wardrobe' | 'drawers' | 'shelf' | 'fridge' | 'washer'
  | 'tv' | 'monitor' | 'ac' | 'lamp' | 'mirror' | 'frame' | 'decor' | 'other'
export type PlaceMount = 'floor' | 'wall' | 'table'
export type PlacePart = { node: string; role: 'door' | 'drawer' | 'lid' | 'recline' | 'screen' | 'lamp'; label?: string
  hinge?: 'left' | 'right' | 'top' | 'bottom' | 'back'; angle?: number; slideCm?: number; light?: 'warm' | 'cool' }
export type PlaceHotspot = { label: string; text: string; pos: [number, number, number] }
export type PlaceVariant = { name: string; color: string; material?: string }
export type PlaceCheck = { sizeCm: { w: number; h: number; d: number }; ratio: { w: number; h: number; d: number }
  worstPct: number; trueSize: boolean; proportionsOff: boolean; nodes: string[]; materials: string[]; triangles: number
  bytes: number; mobileOk: boolean; meshopt: boolean }
export type PlaceProduct = {
  id: number; sku: string; name: string; kind: PlaceKind; mount: PlaceMount; widthCm: number; depthCm: number; heightCm: number
  priceInr: number | null; screenInches: number | null; model: string | null; arModel: string | null; photo: string | null
  parts: PlacePart[]; hotspots: PlaceHotspot[]; variants: PlaceVariant[]; specs: { label: string; value: string }[]
  brand: { id: number; name: string; slug: string; city: string | null }; path: string
  status?: 'draft' | 'live'; check?: PlaceCheck | null; modelBytes?: number | null; approvedAt?: string | null
}
export type PlaceProductIn = { sku: string; name: string; kind: PlaceKind; mount?: PlaceMount; widthCm: number; depthCm: number
  heightCm: number; priceInr?: number | null; screenInches?: number | null }
export type RoomItem = { product: number; x: number; z: number; y: number; rot: number; on: 'floor' | 'wall'; state: Record<string, boolean> }
export type RoomIn = { name: string; width: number; length: number; height: number; items: RoomItem[] }
export type RoomOut = { shareId: string; name: string; room: { width: number; length: number; height: number }
  items: (RoomItem & { item: PlaceProduct })[]; missing: number; path: string; editKey?: string }

export const place = {
  mine: () => request<{ products: PlaceProduct[] }>('/brand/place-products'),
  create: (b: PlaceProductIn) => request<{ product: PlaceProduct }>('/brand/place-products', { method: 'POST', body: b }),
  update: (id: number, b: PlaceProductIn) => request<{ product: PlaceProduct }>(`/brand/place-products/${id}`, { method: 'PUT', body: b }),
  remove: (id: number) => request<void>(`/brand/place-products/${id}`, { method: 'DELETE' }),
  uploadModel: (id: number, glb: Blob, ar?: Blob) => { const f = new FormData(); f.append('model', glb, 'model.glb'); if (ar) f.append('ar', ar, 'ar.glb'); return upload<{ product: PlaceProduct }>(`/brand/place-products/${id}/model`, f) },
  uploadPhoto: (id: number, photo: Blob) => { const f = new FormData(); f.append('photo', photo, 'photo.jpg'); return upload<{ product: PlaceProduct }>(`/brand/place-products/${id}/photo`, f) },
  setup: (id: number, b: { parts: PlacePart[]; hotspots: PlaceHotspot[]; variants: PlaceVariant[]; specs: { label: string; value: string }[] }) =>
    request<{ product: PlaceProduct }>(`/brand/place-products/${id}/setup`, { method: 'PUT', body: b }),
  approve: (id: number, confirmProportions = false) => request<{ product: PlaceProduct }>(`/brand/place-products/${id}/approve`, { method: 'POST', body: { confirmProportions } }),
  unpublish: (id: number) => request<{ product: PlaceProduct }>(`/brand/place-products/${id}/unpublish`, { method: 'POST', body: {} }),
  shop: (slug: string) => request<{ brand: PlaceProduct['brand']; products: PlaceProduct[] }>(`/place/${encodeURIComponent(slug)}`),
  one: (slug: string, sku: string) => request<{ product: PlaceProduct }>(`/place/${encodeURIComponent(slug)}/${encodeURIComponent(sku)}`),
  saveRoom: (b: RoomIn) => request<RoomOut>('/place/rooms', { method: 'POST', body: b }),
  updateRoom: (id: string, key: string, b: RoomIn) => request<RoomOut>(`/place/rooms/${id}`, { method: 'PUT', body: b, headers: { 'X-Room-Key': key } }),
  room: (id: string) => request<RoomOut>(`/place/rooms/${encodeURIComponent(id)}`),
}

// ---------------------------------------------------------------- Phase 14: size advice learns, Size Translator

export type FitZones = 'round' | 'length'
export type LearnedFit = {
  category: string; categoryLabel: string; productId: number | null; productName: string | null; zones: FitZones
  applied: number; estimate: number; low: number; high: number; items: number; smaller: number; bigger: number
  since: string; until?: string | null; optedOut: boolean
}
export type LearningPage = { enabled: boolean; sizeReference: boolean; minItems: number; current: LearnedFit[]; changes: LearnedFit[] }
export type SizeCategory = { category: string; label: string; sizes: string[] }
export type ReferenceBrand = { slug: string; name: string; categories: SizeCategory[]; published?: boolean; source?: string }
export type WornFit = 'good' | 'small' | 'large'
export type WornSize = { id: number; brand: string; brandName: string; category: string; categoryLabel: string; size: string; fit: WornFit }
export type Translation = {
  size: string; sure: boolean; alternative: string | null; chartSize: string; shoppers: number | null
  brand: string; category: string; product: string | null
  /** garment: both brands' charts on FitVerse; published: the target brand's own published chart */
  basis?: 'garment' | 'published'; chartTitle?: string; source?: string; copiedOn?: string
}

export const learning = {
  get: () => request<LearningPage>('/brand/fit-learning'),
  run: () => request<LearningPage>('/brand/fit-learning/run', { method: 'POST', body: {} }),
  settings: (b: { enabled?: boolean; sizeReference?: boolean }) => request<LearningPage>('/brand/fit-learning/settings', { method: 'PUT', body: b }),
  optout: (b: { category: string; productId?: number | null; zones: FitZones; off: boolean }) =>
    request<LearningPage>('/brand/fit-learning/optout', { method: 'PUT', body: b }),
}

export const translator = {
  brands: () => request<{ brands: ReferenceBrand[]; standard: { categories: SizeCategory[] } }>('/size-translator/brands'),
  translate: (from: { brand: string; category: string; size: string; fit?: WornFit }, to: { brand: string; sku?: string; category?: string }, src = 'link') =>
    request<Translation>(`/size-translator?src=${src}`, { method: 'POST', body: { from, to } }),
  mine: () => request<{ sizes: WornSize[] }>('/me/sizes'),
  save: (w: { brand: string; category: string; size: string; fit: WornFit }) => request<{ sizes: WornSize[] }>('/me/sizes', { method: 'PUT', body: w }),
  remove: (id: number) => request<void>(`/me/sizes/${id}`, { method: 'DELETE' }),
}

// ------------------------------------------------------------------ Phase 17: brands' published size charts

export type FitZone = { zone: string; status: 'snug' | 'ideal' | 'relaxed' }
export type Audience = 'women' | 'men' | 'all'
export type PublishedChartInfo = {
  id: number; slug: string; brand: string; title: string; category: string; categoryLabel: string; audience: Audience
  measure: 'body' | 'garment'; sizes: string[]; source: string; copiedOn: string; fitNote: string | null; learned: boolean
}
export type BrandSize = PublishedChartInfo & {
  yours: { size: string; alternative: string | null; verdict: 'green' | 'amber' | 'red'; outside: 'above' | 'below' | null; zones: FitZone[] } | null
  reported: { id: number; size: string; fit: WornFit } | null
}
export type ChartRow = Record<string, string | null> & { label: string }
export type AdminChart = PublishedChartInfo & {
  status: 'draft' | 'live'; unit: 'cm' | 'in'; flat: boolean; rows: ChartRow[]; cm: Record<string, number | string>[]
  brandWebsite: string | null; enteredBy: string; updatedAt: string; reportsTotal: number
  learning: { applied: number; estimate: number | null; low: number | null; high: number | null; bodyReports: number; at: string | null; needs: number }
}
export type ChartInput = {
  brandName: string; brandWebsite?: string | null; title: string; category: string; audience: Audience; measure: 'body' | 'garment'
  unit: 'cm' | 'in'; flat: boolean; rows: ChartRow[]; fitNote?: string | null; sourceUrl: string; copiedOn: string; status: 'draft' | 'live'
}
export const brandCharts = {
  mine: () => request<{ hasBody: boolean; charts: BrandSize[] }>('/me/brand-sizes'),
  adminList: () => request<{ charts: AdminChart[]; categories: { category: string; label: string }[] }>('/admin/brand-charts'),
  check: (c: Pick<ChartInput, 'rows' | 'unit' | 'measure' | 'flat' | 'category'>) =>
    request<{ cm: Record<string, number | string>[]; problems: string[]; warnings: string[] }>('/admin/brand-charts/check', { method: 'POST', body: c }),
  create: (c: ChartInput) => request<{ chart: AdminChart }>('/admin/brand-charts', { method: 'POST', body: c }),
  update: (id: number, c: ChartInput) => request<{ chart: AdminChart }>(`/admin/brand-charts/${id}`, { method: 'PUT', body: c }),
  remove: (id: number) => request<void>(`/admin/brand-charts/${id}`, { method: 'DELETE' }),
  learn: () => request<{ results: Record<string, { applied: number; reports: number }> }>('/admin/brand-charts/learn', { method: 'POST', body: {} }),
}

// ------------------------------------------------------------------ wording review (Phase 18)

export type SuggestionStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn'
export type WordingSuggestion = {
  id: number; lang: Lang; lineId: string; key: string; english: string; before: string; text: string; note: string | null
  page: string | null; status: SuggestionStatus; reason: string | null; createdAt: string; decidedAt: string | null
  reviewer?: string | null; liveNow?: string | null
}
export type WordingLine = { id: number; lang: Lang; lineId: string; key: string; english: string; before: string; text: string; approvedBy: string; updatedAt: string }
export type Reviewer = { id: number; name: string; email: string; languages: Lang[]; suggestions: number }
export type ServerLine = { i: number; id: string; key: string; english: string; builtIn: string; now: string; group: string; hint: string }

export const wording = {
  live: (lang: Lang) => request<{ lang: Lang; version: string; lines: Record<string, string> }>(`/wording/${lang}`),
  mine: () => request<{ languages: Lang[]; suggestions: WordingSuggestion[] }>('/wording/review'),
  suggest: (b: { lang: Lang; lineId: string; key: string; english: string; before: string; builtIn?: string; text: string; note?: string; page?: string }) =>
    request<{ suggestion: WordingSuggestion }>('/wording/suggestions', { method: 'POST', body: b }),
  withdraw: (id: number) => request<void>(`/wording/suggestions/${id}`, { method: 'DELETE' }),
  serverLines: (lang: Lang) => request<{ lang: Lang; groups: Record<string, string>; lines: ServerLine[] }>(`/wording/server-lines/${lang}`),
  queue: (status: 'pending' | 'approved' | 'rejected', lang?: Lang) =>
    request<{ suggestions: WordingSuggestion[]; pending: Partial<Record<Lang, number>> }>(`/admin/wording?status=${status}${lang ? `&lang=${lang}` : ''}`),
  approve: (id: number, text?: string) => request<{ suggestion: WordingSuggestion; line: WordingLine }>(`/admin/wording/${id}/approve`, { method: 'POST', body: text === undefined ? {} : { text } }),
  reject: (id: number, reason?: string) => request<{ suggestion: WordingSuggestion }>(`/admin/wording/${id}/reject`, { method: 'POST', body: { reason: reason || null } }),
  liveLines: (lang?: Lang) => request<{ lines: WordingLine[] }>(`/admin/wording/live${lang ? `?lang=${lang}` : ''}`),
  undo: (id: number) => request<void>(`/admin/wording/live/${id}`, { method: 'DELETE' }),
  reviewers: () => request<{ reviewers: Reviewer[] }>('/admin/reviewers'),
  setReviewer: (email: string, languages: Lang[]) => request<{ reviewer: Reviewer }>('/admin/reviewers', { method: 'PUT', body: { email, languages } }),
}

/** The invite code from a For brands link, kept for this browser tab until the brand is created. */
export const inviteCode = {
  get: () => { try { return sessionStorage.getItem('fv-ref') || '' } catch { return '' } },
  set: (c: string) => { try { if (c) sessionStorage.setItem('fv-ref', c.toUpperCase()) } catch { /* private mode */ } },
  clear: () => { try { sessionStorage.removeItem('fv-ref') } catch { /* private mode */ } },
}

// ------------------------------------------------------------------ Phase 27 · launch operations (staff only)

export type OpsJob = { id: number; kind: string; attempts: number; error: string | null; createdAt: string }
export type AdminOps = {
  jobs: { counts: { queued: number; running: number; done: number; dead: number }; oldestQueuedMinutes: number; dead: OpsJob[] }
  cache: { backend: 'redis' | 'memory'; up: boolean | null; hits: number; misses: number; errors: number }
  storage: 'r2' | 'disk'
  photoJobs: { capacity: number; running: number; waiting: number; busy: number }
}
export type QaStatus = 'todo' | 'pass' | 'fail'
export type QaCheck = { id: number; area: string; item: string; how: string; link: string | null; status: QaStatus; note: string | null; reviewedBy: string | null; reviewedAt: string | null }
export type QaRelease = {
  id: number; name: string; createdBy: string; createdAt: string; signedOffBy: string | null; signedOffAt: string | null
  counts: Record<QaStatus, number>; ready: boolean; checks: QaCheck[]
}
export type Rate = { items: number; returned: number; rate: number | null; low: number | null; high: number | null }
export type BrandAnalytics = {
  brand: { id: number; name: string; slug: string }
  since: string | null
  returns: { beforeFitVerse: Rate; afterFitVerse: Rate; sizedOrders: Rate; otherOrders: Rate }
  conversion90d: { checkers: number; sizedOrders: number; withCheck: number | null; visitorsWithoutCheck: number; otherOrders: number; withoutCheck: number | null; uplift: number | null; note: string }
}
export type AdminAnalytics = {
  brands: BrandAnalytics[]
  accuracy: (Rate & { month: string; sizeMissRate: number | null })[]
  gpu: { month: string; aiTryOns: number; gpuCostInr: number; revenueInr: number; costShare: number | null; revenuePerTryOnInr: number | null }[]
  gpuCostPerTryOnInr: number
  minItems: number
}

export const launchOps = {
  ops: () => request<AdminOps>('/admin/ops'),
  retryJob: (id: number) => request<{ jobs: AdminOps['jobs'] }>(`/admin/jobs/${id}/retry`, { method: 'POST' }),
  qa: () => request<{ releases: QaRelease[]; toursNote: string }>('/admin/qa'),
  newRelease: (name: string) => request<{ release: QaRelease }>('/admin/qa', { method: 'POST', body: { name } }),
  mark: (id: number, status: QaStatus, note?: string) => request<{ release: QaRelease }>(`/admin/qa/checks/${id}`, { method: 'PATCH', body: { status, note: note ?? null } }),
  signOff: (id: number) => request<{ release: QaRelease }>(`/admin/qa/${id}/sign-off`, { method: 'POST' }),
  analytics: () => request<AdminAnalytics>('/admin/analytics'),
}
