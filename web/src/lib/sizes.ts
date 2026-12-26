/**
 * General size guide from body measurements (cm). Uses the common Indian ready-made sizing:
 * men's shirts by chest in inches (38 = S … 46 = XXL), women's tops by bust, trousers by waist
 * in inches with inseam length. Each brand cuts differently; Fit Check (Phase 2) compares
 * against a product's own garment measurements for the exact pick.
 */

import { translator, words, type Lang } from './i18n'

export type Cut = 'men' | 'women'

export const SIZE_WORDS = words({
  en: { shirt: 'Shirt / T-shirt', kurta: 'Kurta', top: 'Top / Kurti', blouse: 'Blouse', jeans: 'Jeans / Trousers', pants: 'Pants / Jeans',
    chest: 'Chest {n}″', lengthToSuit: 'length to suit {n} cm', bust: 'Bust {n}″', blouseRule: 'Blouse size = bust in inches', waist: 'Waist {n}″',
    inseam: 'inseam {n}″', hips: 'hips {n}″' },
  ta: { shirt: 'சட்டை / டி-சர்ட்', kurta: 'குர்தா', top: 'டாப் / குர்தி', blouse: 'ரவிக்கை', jeans: 'ஜீன்ஸ் / பேண்ட்', pants: 'பேண்ட் / ஜீன்ஸ்',
    chest: 'மார்பு {n}″', lengthToSuit: 'ஏற்ற நீளம் {n} செ.மீ.', bust: 'மார்பு {n}″', blouseRule: 'ரவிக்கை சைஸ் = மார்பளவு அங்குலத்தில்', waist: 'இடுப்பு {n}″',
    inseam: 'உள் கால் நீளம் {n}″', hips: 'ஹிப் {n}″' },
  hi: { shirt: 'शर्ट / टी-शर्ट', kurta: 'कुर्ता', top: 'टॉप / कुर्ती', blouse: 'ब्लाउज़', jeans: 'जींस / पैंट', pants: 'पैंट / जींस',
    chest: 'छाती {n}″', lengthToSuit: 'सही लंबाई {n} सेमी', bust: 'बस्ट {n}″', blouseRule: 'ब्लाउज़ साइज़ = बस्ट इंच में', waist: 'कमर {n}″',
    inseam: 'अंदरूनी लंबाई {n}″', hips: 'कूल्हे {n}″' },
  te: { shirt: 'చొక్కా / టీ-షర్ట్', kurta: 'కుర్తా', top: 'టాప్ / కుర్తీ', blouse: 'జాకెట్టు', jeans: 'జీన్స్ / ప్యాంట్', pants: 'ప్యాంట్ / జీన్స్',
    chest: 'ఛాతీ {n}″', lengthToSuit: 'తగిన పొడవు {n} సెం.మీ.', bust: 'ఛాతీ {n}″', blouseRule: 'జాకెట్టు సైజు = ఛాతీ కొలత అంగుళాలలో', waist: 'నడుము {n}″',
    inseam: 'లోపలి కాలి పొడవు {n}″', hips: 'హిప్ {n}″' },
  kn: { shirt: 'ಶರ್ಟ್ / ಟಿ-ಶರ್ಟ್', kurta: 'ಕುರ್ತಾ', top: 'ಟಾಪ್ / ಕುರ್ತಿ', blouse: 'ರವಿಕೆ', jeans: 'ಜೀನ್ಸ್ / ಪ್ಯಾಂಟ್', pants: 'ಪ್ಯಾಂಟ್ / ಜೀನ್ಸ್',
    chest: 'ಎದೆ {n}″', lengthToSuit: 'ಸೂಕ್ತ ಉದ್ದ {n} ಸೆಂ.ಮೀ.', bust: 'ಎದೆ {n}″', blouseRule: 'ರವಿಕೆ ಸೈಜ್ = ಎದೆಯ ಅಳತೆ ಇಂಚುಗಳಲ್ಲಿ', waist: 'ಸೊಂಟ {n}″',
    inseam: 'ಒಳಗಿನ ಕಾಲಿನ ಉದ್ದ {n}″', hips: 'ಹಿಪ್ {n}″' },
  ml: { shirt: 'ഷർട്ട് / ടി-ഷർട്ട്', kurta: 'കുർത്ത', top: 'ടോപ്പ് / കുർത്തി', blouse: 'ബ്ലൗസ്', jeans: 'ജീൻസ് / പാന്റ്സ്', pants: 'പാന്റ്സ് / ജീൻസ്',
    chest: 'നെഞ്ച് {n}″', lengthToSuit: 'അനുയോജ്യമായ നീളം {n} സെ.മീ.', bust: 'നെഞ്ച് {n}″', blouseRule: 'ബ്ലൗസ് സൈസ് = നെഞ്ചളവ് ഇഞ്ചിൽ', waist: 'അരക്കെട്ട് {n}″',
    inseam: 'അകംകാൽ നീളം {n}″', hips: 'ഹിപ്പ് {n}″' },
})
export type Size = { item: string; size: string; detail: string; between?: boolean }

const IN = 2.54
const toIn = (cm: number) => cm / IN

const MEN_SHIRT: [number, string][] = [[36, 'XS'], [38, 'S'], [40, 'M'], [42, 'L'], [44, 'XL'], [46, 'XXL'], [48, '3XL'], [50, '4XL']]
// Women's tops: body bust (inches) upper bound → letter size
const WOMEN_TOP: [number, string][] = [[32, 'XS'], [34, 'S'], [36, 'M'], [38, 'L'], [40, 'XL'], [42, 'XXL'], [44, '3XL'], [46, '4XL']]

function pick<T>(table: [number, T][], value: number): { label: T; between: boolean } {
  for (let i = 0; i < table.length; i++) {
    if (value <= table[i][0]) {
      // within 0.5" of the lower size's limit means "between sizes"
      const between = i > 0 && value - table[i - 1][0] < 0.5
      return { label: table[i][1], between }
    }
  }
  return { label: table[table.length - 1][1], between: false }
}

export function sizeGuide(v: Partial<Record<string, number>>, cut: Cut, lang: Lang = 'en'): Size[] {
  const t = translator(SIZE_WORDS, lang)
  const out: Size[] = []
  if (v.chest) {
    const chestIn = toIn(v.chest)
    if (cut === 'men') {
      const { label, between } = pick(MEN_SHIRT, chestIn)
      const number = MEN_SHIRT.find(([, l]) => l === label)![0]
      out.push({ item: t('shirt'), size: `${label} · ${number}`, detail: t('chest', { n: chestIn.toFixed(1) }), between })
      out.push({ item: t('kurta'), size: label, detail: `${t('chest', { n: chestIn.toFixed(1) })}${v.torso ? ` · ${t('lengthToSuit', { n: Math.round(v.torso * 2.1) })}` : ''}`, between })
    } else {
      const { label, between } = pick(WOMEN_TOP, chestIn)
      out.push({ item: t('top'), size: label, detail: t('bust', { n: chestIn.toFixed(1) }), between })
      out.push({ item: t('blouse'), size: `${Math.round(chestIn)}`, detail: t('blouseRule'), between: false })
    }
  }
  if (v.waist) {
    const waistIn = toIn(v.waist)
    // trouser sizes go up in 2″ steps; take the next size up unless within ½″ of the smaller one
    const w = Math.max(26, Math.min(46, Math.ceil((waistIn - 0.5) / 2) * 2))
    const lengthIn = v.inseam ? Math.round(toIn(v.inseam)) : null
    if (cut === 'men') {
      out.push({ item: t('jeans'), size: lengthIn ? `${w} W × ${lengthIn} L` : `${w} W`, detail: `${t('waist', { n: waistIn.toFixed(1) })}${lengthIn ? ` · ${t('inseam', { n: lengthIn })}` : ''}` })
    } else {
      const hipIn = v.hip ? toIn(v.hip) : waistIn + 10
      const { label } = pick(WOMEN_TOP.map(([b, l]) => [b + 2, l] as [number, string]), hipIn - 2)
      out.push({ item: t('pants'), size: `${label} · ${w}`, detail: `${t('waist', { n: waistIn.toFixed(1) })} · ${t('hips', { n: hipIn.toFixed(1) })}` })
    }
  }
  return out
}
