import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Languages, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { RingsLoader } from '../components/RingsLoader'
import { BrandSizes } from '../components/BrandSizes'
import { SizeTranslator } from '../components/SizeTranslator'
import { useToast } from '../components/Toast'
import { ApiError, translator, type WornSize } from '../lib/api'
import { cn } from '../lib/cn'
import { categoryName, useCommon, useT, words } from '../lib/i18n'

const W = words({
  en: { removeOne: 'Remove {size} at {brand}', 'fit.good': 'Fits well', 'fit.small': 'A bit tight', 'fit.large': 'A bit loose', failed: "That didn't work.",
    kicker: 'Size Translator', title: 'My sizes',
    lead: "Sizes you wear in other brands. We use them to find your size in a brand you haven't tried. Counted together with other shoppers' (never shown one by one), they also teach FitVerse how brands' sizes compare.",
    loading: 'Loading your sizes',
    empty: "No sizes saved yet. Pick a brand you know below, then press <b>Save to My sizes</b>. Or <scan>do a Body Scan</scan>: it measures you, so it's even more exact." },
  ta: { removeOne: '{brand}-இல் {size}-ஐ நீக்கு', 'fit.good': 'நன்றாகப் பொருந்துகிறது', 'fit.small': 'கொஞ்சம் இறுக்கம்', 'fit.large': 'கொஞ்சம் தளர்வு', failed: 'அது வேலை செய்யவில்லை.',
    kicker: 'சைஸ் மாற்றி', title: 'என் சைஸ்கள்',
    lead: 'மற்ற பிராண்டுகளில் நீங்கள் அணியும் சைஸ்கள். நீங்கள் இதுவரை முயலாத பிராண்டில் உங்கள் சைஸைக் கண்டுபிடிக்க இவற்றைப் பயன்படுத்துகிறோம். மற்ற வாங்குபவர்களுடையதுடன் சேர்த்து எண்ணப்படும்போது (ஒருவருடையதாகத் தனியாகக் காட்டப்படாது), பிராண்டுகளின் சைஸ்களை ஒப்பிடவும் FitVerse கற்றுக்கொள்கிறது.',
    loading: 'உங்கள் சைஸ்களை ஏற்றுகிறது',
    empty: 'இன்னும் சைஸ் எதுவும் சேமிக்கப்படவில்லை. கீழே உங்களுக்குத் தெரிந்த பிராண்டைத் தேர்ந்தெடுத்து <b>என் சைஸ்களில் சேமி</b> அழுத்துங்கள். அல்லது <scan>பாடி ஸ்கேன் செய்யுங்கள்</scan>: அது உங்களையே அளப்பதால் இன்னும் துல்லியம்.' },
  hi: { removeOne: '{brand} का {size} हटाएँ', 'fit.good': 'अच्छा फ़िट', 'fit.small': 'थोड़ा तंग', 'fit.large': 'थोड़ा ढीला', failed: 'यह नहीं हो पाया।',
    kicker: 'साइज़ कन्वर्टर', title: 'मेरे साइज़',
    lead: 'दूसरे ब्रांड्स में आप जो साइज़ पहनते हैं। जिस ब्रांड को आपने अभी तक नहीं आज़माया, उसमें आपका साइज़ ढूँढने के लिए हम इनका इस्तेमाल करते हैं। दूसरे खरीदारों के साइज़ के साथ मिलाकर गिनने पर (कभी अलग-अलग नहीं दिखाए जाते), ये FitVerse को यह भी सिखाते हैं कि ब्रांड्स के साइज़ आपस में कैसे मिलते हैं।',
    loading: 'आपके साइज़ लोड हो रहे हैं',
    empty: 'अभी कोई साइज़ सेव नहीं है। नीचे कोई जाना-पहचाना ब्रांड चुनें, फिर <b>मेरे साइज़ में सेव करें</b> दबाएँ। या <scan>बॉडी स्कैन करें</scan>: यह आपको नापता है, इसलिए और भी सटीक है।' },
  te: { removeOne: '{brand}లో {size} తీసివేయండి', 'fit.good': 'బాగా సరిపోతుంది', 'fit.small': 'కొంచెం బిగుతు', 'fit.large': 'కొంచెం వదులు', failed: 'అది పని చేయలేదు.',
    kicker: 'సైజ్ ట్రాన్స్‌లేటర్', title: 'నా సైజులు',
    lead: 'ఇతర బ్రాండ్‌లలో మీరు ధరించే సైజులు. మీరు ఇంకా ప్రయత్నించని బ్రాండ్‌లో మీ సైజు కనుగొనడానికి వీటిని వాడతాము. ఇతర కొనుగోలుదారులవాటితో కలిపి లెక్కిస్తే (ఒక్కొక్కటిగా ఎప్పుడూ చూపించము), బ్రాండ్‌ల సైజులు ఎలా పోలుతాయో కూడా FitVerse నేర్చుకుంటుంది.',
    loading: 'మీ సైజులు లోడ్ అవుతున్నాయి',
    empty: 'ఇంకా సైజులు సేవ్ చేయలేదు. కింద మీకు తెలిసిన బ్రాండ్ ఎంచుకుని, <b>నా సైజులలో సేవ్ చేయండి</b> నొక్కండి. లేదా <scan>బాడీ స్కాన్ చేయండి</scan>: అది మిమ్మల్నే కొలుస్తుంది, కాబట్టి ఇంకా ఖచ్చితం.' },
  kn: { removeOne: '{brand}ನಲ್ಲಿ {size} ತೆಗೆದುಹಾಕಿ', 'fit.good': 'ಚೆನ್ನಾಗಿ ಹೊಂದುತ್ತದೆ', 'fit.small': 'ಸ್ವಲ್ಪ ಬಿಗಿ', 'fit.large': 'ಸ್ವಲ್ಪ ಸಡಿಲ', failed: 'ಅದು ಕೆಲಸ ಮಾಡಲಿಲ್ಲ.',
    kicker: 'ಸೈಜ್ ಟ್ರಾನ್ಸ್‌ಲೇಟರ್', title: 'ನನ್ನ ಸೈಜ್‌ಗಳು',
    lead: 'ಬೇರೆ ಬ್ರ್ಯಾಂಡ್‌ಗಳಲ್ಲಿ ನೀವು ಧರಿಸುವ ಸೈಜ್‌ಗಳು. ನೀವು ಇನ್ನೂ ಪ್ರಯತ್ನಿಸದ ಬ್ರ್ಯಾಂಡ್‌ನಲ್ಲಿ ನಿಮ್ಮ ಸೈಜ್ ಹುಡುಕಲು ಇವನ್ನು ಬಳಸುತ್ತೇವೆ. ಇತರ ಗ್ರಾಹಕರದರೊಂದಿಗೆ ಸೇರಿಸಿ ಎಣಿಸಿದಾಗ (ಒಂದೊಂದಾಗಿ ಎಂದೂ ತೋರಿಸುವುದಿಲ್ಲ), ಬ್ರ್ಯಾಂಡ್‌ಗಳ ಸೈಜ್‌ಗಳು ಹೇಗೆ ಹೋಲುತ್ತವೆ ಎಂಬುದನ್ನೂ FitVerse ಕಲಿಯುತ್ತದೆ.',
    loading: 'ನಿಮ್ಮ ಸೈಜ್‌ಗಳು ಲೋಡ್ ಆಗುತ್ತಿವೆ',
    empty: 'ಇನ್ನೂ ಯಾವ ಸೈಜ್ ಉಳಿಸಿಲ್ಲ. ಕೆಳಗೆ ನಿಮಗೆ ಗೊತ್ತಿರುವ ಬ್ರ್ಯಾಂಡ್ ಆಯ್ಕೆಮಾಡಿ, <b>ನನ್ನ ಸೈಜ್‌ಗಳಲ್ಲಿ ಉಳಿಸಿ</b> ಒತ್ತಿ. ಅಥವಾ <scan>ಬಾಡಿ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ</scan>: ಅದು ನಿಮ್ಮನ್ನೇ ಅಳೆಯುತ್ತದೆ, ಹಾಗಾಗಿ ಇನ್ನೂ ನಿಖರ.' },
  ml: { removeOne: '{brand}-ലെ {size} നീക്കുക', 'fit.good': 'നന്നായി പാകമാകുന്നു', 'fit.small': 'അല്പം ഇറുക്കം', 'fit.large': 'അല്പം അയവ്', failed: 'അത് നടന്നില്ല.',
    kicker: 'സൈസ് ട്രാൻസ്‌ലേറ്റർ', title: 'എന്റെ സൈസുകൾ',
    lead: 'മറ്റ് ബ്രാൻഡുകളിൽ നിങ്ങൾ ധരിക്കുന്ന സൈസുകൾ. നിങ്ങൾ ഇതുവരെ പരീക്ഷിക്കാത്ത ബ്രാൻഡിലെ സൈസ് കണ്ടെത്താൻ ഞങ്ങൾ ഇവ ഉപയോഗിക്കുന്നു. മറ്റ് ഷോപ്പർമാരുടേതിനൊപ്പം ചേർത്ത് എണ്ണുമ്പോൾ (ഒന്നൊന്നായി ഒരിക്കലും കാണിക്കില്ല), ബ്രാൻഡുകളുടെ സൈസുകൾ തമ്മിൽ എങ്ങനെ താരതമ്യം ചെയ്യാമെന്നും FitVerse പഠിക്കുന്നു.',
    loading: 'നിങ്ങളുടെ സൈസുകൾ ലോഡ് ചെയ്യുന്നു',
    empty: 'ഇതുവരെ സൈസുകൾ സേവ് ചെയ്തിട്ടില്ല. താഴെ നിങ്ങൾക്കറിയാവുന്ന ബ്രാൻഡ് തിരഞ്ഞെടുത്ത് <b>എന്റെ സൈസുകളിൽ സേവ് ചെയ്യുക</b> അമർത്തുക. അല്ലെങ്കിൽ <scan>ബോഡി സ്കാൻ ചെയ്യുക</scan>: അത് നിങ്ങളെത്തന്നെ അളക്കുന്നു, അതിനാൽ കൂടുതൽ കൃത്യമാണ്.' },
})


function SavedTag({ w, i, onRemove, busy }: { w: WornSize; i: number; onRemove: () => void; busy: boolean }) {
  const reduce = useReducedMotion()
  const t = useT(W)
  const c = useCommon()
  return (
    <motion.li layout initial={reduce ? false : { opacity: 0, rotateX: -60, y: -10 }} animate={{ opacity: 1, rotateX: 0, y: 0 }}
      exit={{ opacity: 0, scale: 0.9 }} transition={{ type: 'spring', stiffness: 200, damping: 18, delay: i * 0.04 }}
      style={{ transformPerspective: 800, transformOrigin: '50% 0%' }}
      className="relative rounded-[24px] bg-ivory p-5 pt-8 shadow-[0_16px_28px_-18px_rgb(22_18_15/.5)] ring-1 ring-ink/8" data-testid="saved-size">
      <span aria-hidden className="absolute left-6 top-3.5 size-3 rounded-full bg-sand" />
      <p className="truncate text-xs font-bold uppercase tracking-[0.12em] text-muted">{w.brandName}</p>
      <div className="mt-1 flex items-end justify-between gap-3">
        <p className="font-display text-5xl leading-none">{w.size}</p>
        <button type="button" onClick={onRemove} disabled={busy} aria-label={t('removeOne', { size: w.size, brand: w.brandName })}
          className="grid size-11 place-items-center rounded-full text-muted transition-colors hover:bg-kumkum/10 hover:text-kumkum">
          <Trash2 className="size-5" aria-hidden />
        </button>
      </div>
      <p className="mt-2 text-sm text-muted">{categoryName(c, w.category, w.categoryLabel)} · <span className={cn('font-bold', w.fit === 'good' ? 'text-ideal' : 'text-kumkum-deep')}>{t(`fit.${w.fit}`)}</span></p>
    </motion.li>
  )
}

/** /studio/sizes: sizes you wear in other brands, and the Size Translator. */
export default function MySizes() {
  const toast = useToast()
  const t = useT(W)
  const qc = useQueryClient()
  const mine = useQuery({ queryKey: ['my-sizes'], queryFn: translator.mine })
  const remove = useMutation({
    mutationFn: (id: number) => translator.remove(id),
    onSuccess: (_, id) => qc.setQueryData<{ sizes: WornSize[] }>(['my-sizes'], (d) => d && { sizes: d.sizes.filter((w) => w.id !== id) }),
    onError: (e) => toast(e instanceof ApiError ? e.message : t('failed')),
  })
  const sizes = mine.data?.sizes ?? []

  return (
    <section className="min-h-[100svh] pb-24 pt-[104px]">
      <div className="wrap max-w-5xl">
        <p className="text-sm font-bold uppercase tracking-[0.14em] text-peacock">{t('kicker')}</p>
        <h1 className="mt-1 flex items-center gap-3 text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.05]"><Languages className="size-10 text-peacock" aria-hidden /> {t('title')}</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">
          {t('lead')}
        </p>

        <div className="mt-8">
          {mine.isLoading ? <div className="text-kumkum"><RingsLoader label={t('loading')} /></div>
            : sizes.length === 0 ? (
              <p className="rounded-[24px] border-2 border-dashed border-ink/12 p-6 text-muted" data-testid="no-sizes">
                {t.rich('empty', { b: (x) => <b>{x}</b>, scan: (x) => <Link to="/studio/scan" className="font-bold text-ink underline">{x}</Link> })}
              </p>
            ) : (
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <AnimatePresence>
                  {sizes.map((w, i) => <SavedTag key={w.id} w={w} i={i} busy={remove.isPending} onRemove={() => remove.mutate(w.id)} />)}
                </AnimatePresence>
              </ul>
            )}
        </div>

        <BrandSizes className="mt-10" />

        <SizeTranslator className="mt-10" signedIn />
      </div>
    </section>
  )
}
