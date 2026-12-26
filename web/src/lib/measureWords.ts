import type { MeasureKey } from './api'
import { useT, words } from './i18n'

/** Body measurement names and how to take each one, in the shopper's language. */
export const MEASURE_WORDS = words({
  en: {
    'label.height': 'Height', 'label.neck': 'Neck', 'label.shoulder': 'Shoulder width', 'label.chest': 'Chest', 'label.waist': 'Waist', 'label.hip': 'Hips',
    'label.thigh': 'Thigh', 'label.sleeve': 'Sleeve length', 'label.torso': 'Torso length', 'label.inseam': 'Inseam', 'label.outseam': 'Outseam',
    'hint.height': 'Without shoes', 'hint.neck': 'Around the narrowest part, where a collar sits', 'hint.thigh': 'Around the top of one leg',
    'hint.shoulder': 'Shoulder point to shoulder point', 'hint.chest': 'Around the fullest part', 'hint.waist': 'Around the narrowest part',
    'hint.hip': 'Around the fullest part of the hips', 'hint.sleeve': 'Shoulder to wrist, arm relaxed', 'hint.torso': 'Shoulder line to hip line',
    'hint.inseam': 'Crotch to ankle', 'hint.outseam': 'Waist to floor',
  },
  ta: {
    'label.height': 'உயரம்', 'label.neck': 'கழுத்து', 'label.shoulder': 'தோள் அகலம்', 'label.chest': 'மார்பு', 'label.waist': 'இடுப்பு', 'label.hip': 'ஹிப்',
    'label.thigh': 'தொடை', 'label.sleeve': 'கை நீளம்', 'label.torso': 'உடல் நீளம்', 'label.inseam': 'உள் கால் நீளம்', 'label.outseam': 'வெளிக் கால் நீளம்',
    'hint.height': 'காலணி இல்லாமல்', 'hint.neck': 'காலர் அமரும் மெல்லிய பகுதியைச் சுற்றி', 'hint.thigh': 'ஒரு காலின் மேல் பகுதியைச் சுற்றி',
    'hint.shoulder': 'ஒரு தோள் முனையிலிருந்து மறு தோள் முனை வரை', 'hint.chest': 'மிக அகலமான பகுதியைச் சுற்றி', 'hint.waist': 'மிக மெல்லிய பகுதியைச் சுற்றி',
    'hint.hip': 'ஹிப்பின் மிக அகலமான பகுதியைச் சுற்றி', 'hint.sleeve': 'தோளிலிருந்து மணிக்கட்டு வரை, கை தளர்வாக', 'hint.torso': 'தோள் கோட்டிலிருந்து ஹிப் கோடு வரை',
    'hint.inseam': 'தொடை இடுக்கிலிருந்து கணுக்கால் வரை', 'hint.outseam': 'இடுப்பிலிருந்து தரை வரை',
  },
  hi: {
    'label.height': 'कद', 'label.neck': 'गर्दन', 'label.shoulder': 'कंधे की चौड़ाई', 'label.chest': 'छाती', 'label.waist': 'कमर', 'label.hip': 'कूल्हे',
    'label.thigh': 'जाँघ', 'label.sleeve': 'आस्तीन की लंबाई', 'label.torso': 'धड़ की लंबाई', 'label.inseam': 'अंदरूनी लंबाई', 'label.outseam': 'बाहरी लंबाई',
    'hint.height': 'जूतों के बिना', 'hint.neck': 'सबसे पतले हिस्से के चारों ओर, जहाँ कॉलर आता है', 'hint.thigh': 'एक पैर के ऊपरी हिस्से के चारों ओर',
    'hint.shoulder': 'एक कंधे के सिरे से दूसरे कंधे के सिरे तक', 'hint.chest': 'सबसे चौड़े हिस्से के चारों ओर', 'hint.waist': 'सबसे पतले हिस्से के चारों ओर',
    'hint.hip': 'कूल्हों के सबसे चौड़े हिस्से के चारों ओर', 'hint.sleeve': 'कंधे से कलाई तक, हाथ ढीला रखकर', 'hint.torso': 'कंधे की रेखा से कूल्हे की रेखा तक',
    'hint.inseam': 'जाँघ के जोड़ से टखने तक', 'hint.outseam': 'कमर से ज़मीन तक',
  },
  te: {
    'label.height': 'ఎత్తు', 'label.neck': 'మెడ', 'label.shoulder': 'భుజాల వెడల్పు', 'label.chest': 'ఛాతీ', 'label.waist': 'నడుము', 'label.hip': 'హిప్',
    'label.thigh': 'తొడ', 'label.sleeve': 'చేతి పొడవు', 'label.torso': 'శరీరం పొడవు', 'label.inseam': 'లోపలి కాలి పొడవు', 'label.outseam': 'బయటి కాలి పొడవు',
    'hint.height': 'చెప్పులు లేకుండా', 'hint.neck': 'కాలర్ వచ్చే సన్నని భాగం చుట్టూ', 'hint.thigh': 'ఒక కాలి పై భాగం చుట్టూ',
    'hint.shoulder': 'ఒక భుజం కొన నుండి మరో భుజం కొన వరకు', 'hint.chest': 'అత్యంత వెడల్పైన భాగం చుట్టూ', 'hint.waist': 'అత్యంత సన్నని భాగం చుట్టూ',
    'hint.hip': 'హిప్ అత్యంత వెడల్పైన భాగం చుట్టూ', 'hint.sleeve': 'భుజం నుండి మణికట్టు వరకు, చేయి వదులుగా', 'hint.torso': 'భుజం గీత నుండి హిప్ గీత వరకు',
    'hint.inseam': 'తొడ మొదలు నుండి చీలమండ వరకు', 'hint.outseam': 'నడుము నుండి నేల వరకు',
  },
  kn: {
    'label.height': 'ಎತ್ತರ', 'label.neck': 'ಕುತ್ತಿಗೆ', 'label.shoulder': 'ಭುಜದ ಅಗಲ', 'label.chest': 'ಎದೆ', 'label.waist': 'ಸೊಂಟ', 'label.hip': 'ಹಿಪ್',
    'label.thigh': 'ತೊಡೆ', 'label.sleeve': 'ತೋಳಿನ ಉದ್ದ', 'label.torso': 'ದೇಹದ ಉದ್ದ', 'label.inseam': 'ಒಳಗಿನ ಕಾಲಿನ ಉದ್ದ', 'label.outseam': 'ಹೊರಗಿನ ಕಾಲಿನ ಉದ್ದ',
    'hint.height': 'ಚಪ್ಪಲಿ ಇಲ್ಲದೆ', 'hint.neck': 'ಕಾಲರ್ ಕೂರುವ ತೆಳುವಾದ ಭಾಗದ ಸುತ್ತ', 'hint.thigh': 'ಒಂದು ಕಾಲಿನ ಮೇಲ್ಭಾಗದ ಸುತ್ತ',
    'hint.shoulder': 'ಒಂದು ಭುಜದ ತುದಿಯಿಂದ ಇನ್ನೊಂದು ಭುಜದ ತುದಿಯವರೆಗೆ', 'hint.chest': 'ಅತ್ಯಂತ ಅಗಲವಾದ ಭಾಗದ ಸುತ್ತ', 'hint.waist': 'ಅತ್ಯಂತ ತೆಳುವಾದ ಭಾಗದ ಸುತ್ತ',
    'hint.hip': 'ಹಿಪ್‌ನ ಅತ್ಯಂತ ಅಗಲವಾದ ಭಾಗದ ಸುತ್ತ', 'hint.sleeve': 'ಭುಜದಿಂದ ಮಣಿಕಟ್ಟಿನವರೆಗೆ, ಕೈ ಸಡಿಲವಾಗಿ', 'hint.torso': 'ಭುಜದ ಗೆರೆಯಿಂದ ಹಿಪ್ ಗೆರೆಯವರೆಗೆ',
    'hint.inseam': 'ತೊಡೆಸಂದಿಯಿಂದ ಹಿಮ್ಮಡಿಯವರೆಗೆ', 'hint.outseam': 'ಸೊಂಟದಿಂದ ನೆಲದವರೆಗೆ',
  },
  ml: {
    'label.height': 'ഉയരം', 'label.neck': 'കഴുത്ത്', 'label.shoulder': 'തോളിന്റെ വീതി', 'label.chest': 'നെഞ്ച്', 'label.waist': 'അരക്കെട്ട്', 'label.hip': 'ഹിപ്പ്',
    'label.thigh': 'തുട', 'label.sleeve': 'കൈയുടെ നീളം', 'label.torso': 'ഉടലിന്റെ നീളം', 'label.inseam': 'അകംകാൽ നീളം', 'label.outseam': 'പുറംകാൽ നീളം',
    'hint.height': 'ചെരിപ്പില്ലാതെ', 'hint.neck': 'കോളർ വരുന്ന ഏറ്റവും മെലിഞ്ഞ ഭാഗത്തിന് ചുറ്റും', 'hint.thigh': 'ഒരു കാലിന്റെ മുകൾഭാഗത്തിന് ചുറ്റും',
    'hint.shoulder': 'ഒരു തോളിന്റെ അറ്റം മുതൽ മറ്റേ തോളിന്റെ അറ്റം വരെ', 'hint.chest': 'ഏറ്റവും വീതിയുള്ള ഭാഗത്തിന് ചുറ്റും', 'hint.waist': 'ഏറ്റവും മെലിഞ്ഞ ഭാഗത്തിന് ചുറ്റും',
    'hint.hip': 'ഹിപ്പിന്റെ ഏറ്റവും വീതിയുള്ള ഭാഗത്തിന് ചുറ്റും', 'hint.sleeve': 'തോൾ മുതൽ മണിബന്ധം വരെ, കൈ അയച്ചിട്ട്', 'hint.torso': 'തോൾവര മുതൽ ഹിപ്പ് വര വരെ',
    'hint.inseam': 'തുടയിടുക്ക് മുതൽ കണങ്കാൽ വരെ', 'hint.outseam': 'അരക്കെട്ട് മുതൽ തറ വരെ',
  },
})

export function useMeasureText() {
  const t = useT(MEASURE_WORDS)
  return { label: (k: MeasureKey) => t(`label.${k}`), hint: (k: MeasureKey) => t(`hint.${k}`), lang: t.lang }
}
