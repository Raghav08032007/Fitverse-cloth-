import { Link } from 'react-router'
import { useCommon, useT, words } from '../lib/i18n'
import { Logo } from './Logo'

const W = words({
  en: { about: 'An online trial room for Indian shoppers and brands. Built in Tiruchirappalli.', product: 'Product', how: 'How it works',
    fitMap: 'Fit map', brands: 'For brands', account: 'Account', create: 'Create a profile', privacy: 'Privacy Policy', terms: 'Terms of Use',
    source: 'Return figures: Unicommerce and ClickPost via ClickPost (2024).', legalNote: '' },
  ta: { about: 'இந்திய வாங்குபவர்களுக்கும் பிராண்டுகளுக்குமான ஆன்லைன் டிரையல் ரூம். திருச்சிராப்பள்ளியில் உருவானது.', product: 'சேவை', how: 'எப்படி வேலை செய்கிறது',
    fitMap: 'ஃபிட் வரைபடம்', brands: 'பிராண்டுகளுக்கு', account: 'கணக்கு', create: 'சுயவிவரம் உருவாக்கு', privacy: 'தனியுரிமைக் கொள்கை', terms: 'பயன்பாட்டு விதிமுறைகள்',
    source: 'திருப்பி அனுப்பும் புள்ளிவிவரம்: Unicommerce, ClickPost (ClickPost வழியாக, 2024).', legalNote: '(ஆங்கிலத்தில்)' },
  hi: { about: 'भारतीय खरीदारों और ब्रांड्स के लिए ऑनलाइन ट्रायल रूम। तिरुचिरापल्ली में बना।', product: 'प्रोडक्ट', how: 'यह कैसे काम करता है',
    fitMap: 'फ़िट मैप', brands: 'ब्रांड्स के लिए', account: 'खाता', create: 'प्रोफ़ाइल बनाएँ', privacy: 'निजता नीति', terms: 'उपयोग की शर्तें',
    source: 'वापसी के आँकड़े: Unicommerce और ClickPost (ClickPost के ज़रिए, 2024)।', legalNote: '(अंग्रेज़ी में)' },
  te: { about: 'భారతీయ కొనుగోలుదారులు, బ్రాండ్‌ల కోసం ఆన్‌లైన్ ట్రయల్ రూమ్. తిరుచిరాపల్లిలో తయారైంది.', product: 'ఉత్పత్తి', how: 'ఇది ఎలా పనిచేస్తుంది',
    fitMap: 'ఫిట్ మ్యాప్', brands: 'బ్రాండ్‌ల కోసం', account: 'ఖాతా', create: 'ప్రొఫైల్ సృష్టించండి', privacy: 'గోప్యతా విధానం', terms: 'వినియోగ నిబంధనలు',
    source: 'రిటర్న్ గణాంకాలు: Unicommerce, ClickPost (ClickPost ద్వారా, 2024).', legalNote: '(ఇంగ్లీషులో)' },
  kn: { about: 'ಭಾರತೀಯ ಗ್ರಾಹಕರು ಮತ್ತು ಬ್ರ್ಯಾಂಡ್‌ಗಳಿಗಾಗಿ ಆನ್‌ಲೈನ್ ಟ್ರಯಲ್ ರೂಮ್. ತಿರುಚಿರಾಪಳ್ಳಿಯಲ್ಲಿ ತಯಾರಾಗಿದೆ.', product: 'ಉತ್ಪನ್ನ', how: 'ಇದು ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ',
    fitMap: 'ಫಿಟ್ ಮ್ಯಾಪ್', brands: 'ಬ್ರ್ಯಾಂಡ್‌ಗಳಿಗಾಗಿ', account: 'ಖಾತೆ', create: 'ಪ್ರೊಫೈಲ್ ರಚಿಸಿ', privacy: 'ಗೌಪ್ಯತಾ ನೀತಿ', terms: 'ಬಳಕೆಯ ನಿಯಮಗಳು',
    source: 'ರಿಟರ್ನ್ ಅಂಕಿಅಂಶಗಳು: Unicommerce, ClickPost (ClickPost ಮೂಲಕ, 2024).', legalNote: '(ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ)' },
  ml: { about: 'ഇന്ത്യൻ ഷോപ്പർമാർക്കും ബ്രാൻഡുകൾക്കുമുള്ള ഓൺലൈൻ ട്രയൽ റൂം. തിരുച്ചിറപ്പള്ളിയിൽ നിർമ്മിച്ചത്.', product: 'ഉൽപ്പന്നം', how: 'ഇത് എങ്ങനെ പ്രവർത്തിക്കുന്നു',
    fitMap: 'ഫിറ്റ് മാപ്പ്', brands: 'ബ്രാൻഡുകൾക്ക്', account: 'അക്കൗണ്ട്', create: 'പ്രൊഫൈൽ ഉണ്ടാക്കുക', privacy: 'സ്വകാര്യതാ നയം', terms: 'ഉപയോഗ നിബന്ധനകൾ',
    source: 'റിട്ടേൺ കണക്കുകൾ: Unicommerce, ClickPost (ClickPost വഴി, 2024).', legalNote: '(ഇംഗ്ലീഷിൽ)' },
})

export function Footer() {
  const t = useT(W)
  const c = useCommon()
  return (
    <footer className="bg-ink py-14 text-ivory/70 print:hidden">
      <div className="wrap grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo tone="light" />
          <p className="mt-4 max-w-sm">{t('about')}</p>
        </div>
        <nav aria-label="Product" className="grid content-start gap-1">
          <p className="mb-2 text-sm font-bold uppercase tracking-[0.14em] text-ivory/40">{t('product')}</p>
          <a href="/#how" className="min-h-11 leading-[44px] hover:text-ivory">{t('how')}</a>
          <a href="/#fit-map" className="min-h-11 leading-[44px] hover:text-ivory">{t('fitMap')}</a>
          <a href="/#brands" className="min-h-11 leading-[44px] hover:text-ivory">{t('brands')}</a>
        </nav>
        <nav aria-label="Account" className="grid content-start gap-1">
          <p className="mb-2 text-sm font-bold uppercase tracking-[0.14em] text-ivory/40">{t('account')}</p>
          <Link to="/join" className="min-h-11 leading-[44px] hover:text-ivory">{t('create')}</Link>
          <Link to="/signin" className="min-h-11 leading-[44px] hover:text-ivory">{c('signIn')}</Link>
          <Link to="/privacy" className="min-h-11 leading-[44px] hover:text-ivory">{t('privacy')} {t('legalNote')}</Link>
          <Link to="/terms" className="min-h-11 leading-[44px] hover:text-ivory">{t('terms')} {t('legalNote')}</Link>
        </nav>
      </div>
      <p className="wrap mt-12 border-t border-ivory/10 pt-6 text-xs text-ivory/40">
        {t('source')} © {new Date().getFullYear()} FitVerse.
      </p>
    </footer>
  )
}
