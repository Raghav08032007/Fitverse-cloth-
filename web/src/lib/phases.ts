export type Phase = {
  n: number
  name: string
  line: string
  status: 'live' | 'next' | 'planned'
  to?: string
}

// Plain names, so every feature says what it does. Full map: docs/product-blueprint.md
export const PHASES: Phase[] = [
  { n: 0, name: 'Accounts & Privacy', line: 'Sign up, sign in, and control or delete everything you store.', status: 'live', to: '/studio/settings' },
  { n: 1, name: 'Body Scan & Live Trial Room', line: 'Two photos give your measurements. Upload a cloth photo and see it on you, live.', status: 'live', to: '/studio/scan' },
  { n: 2, name: 'Fit Check & Stores', line: 'Your size for every product, QR Trial Tags in shops, and the Fit Verified guarantee.', status: 'live', to: '/brand' },
  { n: 3, name: 'Realistic Try-On', line: 'A photo-quality picture of you in the item, and FitVerse Lens for any store.', status: 'live', to: '/lens' },
  { n: 4, name: 'Wardrobe & Occasions', line: 'Your own clothes, auto-tagged, planned for weddings, office and travel.', status: 'live', to: '/studio/wardrobe' },
  { n: 5, name: 'Accessory Try-On', line: 'Glasses, watches, earrings, necklaces and rings, live on camera.', status: 'live', to: '/trial-room?tab=accessories' },
  { n: 6, name: 'Complete Look', line: 'Hair colour and makeup live, colours that suit you, and the whole look for every occasion.', status: 'live', to: '/studio/looks' },
  { n: 7, name: 'Design Studio', line: 'A Canva for clothes: design a garment, try it on, publish it as a trend.', status: 'live', to: '/studio/designs' },
  { n: 8, name: 'Tailor & Maker Network', line: 'Alterations and stitching by nearby tailors; brands produce top designs.', status: 'live', to: '/tailors' },
  { n: 9, name: 'Fit ID Everywhere', line: 'One profile on every store, Shopify and WooCommerce plugins, and the app.', status: 'live', to: '/studio/fit-id' },
]
