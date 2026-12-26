import { motion } from 'motion/react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { DepthButton } from '../components/buttons/DepthButton'
import { Field, StrengthMeter } from '../components/Field'
import { ApiError } from '../lib/api'
import { useSignup } from '../lib/auth'
import { cn } from '../lib/cn'
import { useCommon, useT, words } from '../lib/i18n'
import { AuthShell } from './AuthShell'

const W = words({
  en: { titleBrand: 'Create your FitVerse account', title: 'Create your fit profile',
    leadBrand: 'First your own account; next, your brand. Your trial starts when you add it.',
    lead: 'Free for shoppers. It takes a minute now and saves a return later.', form: 'Create account', name: 'Your name', email: 'Email', password: 'Password',
    noName: 'Please tell us your name.', badEmail: 'Enter a valid email address.', shortPw: 'Use at least 8 characters.',
    weakPw: 'Use at least one letter and one number.', noPromise: 'Please accept the privacy promise to continue.',
    promise: '<b>My privacy promise:</b> photos are deleted after measuring, shops never see my body numbers unless I allow it, and I can delete everything at any time. I\'m 18 or older and accept the Terms.',
    read: 'Read the <privacy>Privacy Policy</privacy> and <terms>Terms of Use</terms>.', english: '', submit: 'Create my profile', have: 'Already have one?' },
  ta: { titleBrand: 'உங்கள் FitVerse கணக்கை உருவாக்குங்கள்', title: 'உங்கள் ஃபிட் சுயவிவரத்தை உருவாக்குங்கள்',
    leadBrand: 'முதலில் உங்கள் சொந்தக் கணக்கு; அடுத்து உங்கள் பிராண்ட். பிராண்டைச் சேர்த்ததும் சோதனைக் காலம் தொடங்கும்.',
    lead: 'வாங்குபவர்களுக்கு இலவசம். இப்போது ஒரு நிமிடம் ஆகும்; பிறகு ஒரு ரிட்டர்னைத் தவிர்க்கும்.', form: 'கணக்கு உருவாக்கு', name: 'உங்கள் பெயர்', email: 'மின்னஞ்சல்', password: 'கடவுச்சொல்',
    noName: 'உங்கள் பெயரைச் சொல்லுங்கள்.', badEmail: 'சரியான மின்னஞ்சல் முகவரியை உள்ளிடவும்.', shortPw: 'குறைந்தது 8 எழுத்துகள் வேண்டும்.',
    weakPw: 'குறைந்தது ஓர் எழுத்தும் ஓர் எண்ணும் வேண்டும்.', noPromise: 'தொடர, தனியுரிமை உறுதிமொழியை ஏற்றுக்கொள்ளுங்கள்.',
    promise: '<b>என் தனியுரிமை உறுதிமொழி:</b> அளவெடுத்த பின் படங்கள் நீக்கப்படும்; நான் அனுமதிக்காமல் கடைகள் என் உடல் அளவுகளைப் பார்க்காது; எப்போது வேண்டுமானாலும் அனைத்தையும் நீக்கலாம். எனக்கு 18 வயது அல்லது அதற்கு மேல்; விதிமுறைகளை ஏற்கிறேன்.',
    read: '<privacy>தனியுரிமைக் கொள்கை</privacy>, <terms>பயன்பாட்டு விதிமுறைகள்</terms> ஆகியவற்றைப் படியுங்கள்.', english: '(இப்போதைக்கு ஆங்கிலத்தில் மட்டும்)', submit: 'என் சுயவிவரத்தை உருவாக்கு', have: 'ஏற்கெனவே கணக்கு உள்ளதா?' },
  hi: { titleBrand: 'अपना FitVerse खाता बनाएँ', title: 'अपनी फ़िट प्रोफ़ाइल बनाएँ',
    leadBrand: 'पहले आपका अपना खाता; फिर आपका ब्रांड। ब्रांड जोड़ते ही आपका ट्रायल शुरू होगा।',
    lead: 'खरीदारों के लिए मुफ़्त। अभी एक मिनट लगेगा, बाद में एक वापसी बचेगी।', form: 'खाता बनाएँ', name: 'आपका नाम', email: 'ईमेल', password: 'पासवर्ड',
    noName: 'कृपया अपना नाम बताएँ।', badEmail: 'सही ईमेल पता लिखें।', shortPw: 'कम से कम 8 अक्षर रखें।',
    weakPw: 'कम से कम एक अक्षर और एक अंक रखें।', noPromise: 'आगे बढ़ने के लिए निजता का वादा स्वीकार करें।',
    promise: '<b>मेरी निजता का वादा:</b> नाप लेने के बाद फ़ोटो मिटा दी जाती हैं, मेरी अनुमति के बिना दुकानें मेरे शरीर के नाप नहीं देखतीं, और मैं कभी भी सब कुछ मिटा सकता/सकती हूँ। मेरी उम्र 18 या उससे ज़्यादा है और मैं शर्तें स्वीकार करता/करती हूँ।',
    read: '<privacy>निजता नीति</privacy> और <terms>उपयोग की शर्तें</terms> पढ़ें।', english: '(अभी केवल अंग्रेज़ी में)', submit: 'मेरी प्रोफ़ाइल बनाएँ', have: 'पहले से खाता है?' },
  te: { titleBrand: 'మీ FitVerse ఖాతా సృష్టించండి', title: 'మీ ఫిట్ ప్రొఫైల్ సృష్టించండి',
    leadBrand: 'ముందు మీ సొంత ఖాతా; తర్వాత మీ బ్రాండ్. బ్రాండ్ చేర్చినప్పుడు మీ ట్రయల్ మొదలవుతుంది.',
    lead: 'కొనుగోలుదారులకు ఉచితం. ఇప్పుడు ఒక్క నిమిషం పడుతుంది, తర్వాత ఒక రిటర్న్ తప్పుతుంది.', form: 'ఖాతా సృష్టించండి', name: 'మీ పేరు', email: 'ఈమెయిల్', password: 'పాస్‌వర్డ్',
    noName: 'దయచేసి మీ పేరు చెప్పండి.', badEmail: 'సరైన ఈమెయిల్ చిరునామా ఇవ్వండి.', shortPw: 'కనీసం 8 అక్షరాలు వాడండి.',
    weakPw: 'కనీసం ఒక అక్షరం, ఒక అంకె వాడండి.', noPromise: 'కొనసాగడానికి గోప్యతా హామీని అంగీకరించండి.',
    promise: '<b>నా గోప్యతా హామీ:</b> కొలిచిన తర్వాత ఫోటోలు తొలగించబడతాయి, నేను అనుమతిస్తే తప్ప దుకాణాలు నా శరీర కొలతలు చూడవు, ఎప్పుడైనా అన్నీ తొలగించవచ్చు. నా వయసు 18 లేదా అంతకంటే ఎక్కువ, నిబంధనలను అంగీకరిస్తున్నాను.',
    read: '<privacy>గోప్యతా విధానం</privacy>, <terms>వినియోగ నిబంధనలు</terms> చదవండి.', english: '(ప్రస్తుతం ఇంగ్లీషులో మాత్రమే)', submit: 'నా ప్రొఫైల్ సృష్టించండి', have: 'ఇప్పటికే ఖాతా ఉందా?' },
  kn: { titleBrand: 'ನಿಮ್ಮ FitVerse ಖಾತೆ ರಚಿಸಿ', title: 'ನಿಮ್ಮ ಫಿಟ್ ಪ್ರೊಫೈಲ್ ರಚಿಸಿ',
    leadBrand: 'ಮೊದಲು ನಿಮ್ಮ ಸ್ವಂತ ಖಾತೆ; ನಂತರ ನಿಮ್ಮ ಬ್ರ್ಯಾಂಡ್. ಬ್ರ್ಯಾಂಡ್ ಸೇರಿಸಿದಾಗ ನಿಮ್ಮ ಟ್ರಯಲ್ ಶುರುವಾಗುತ್ತದೆ.',
    lead: 'ಗ್ರಾಹಕರಿಗೆ ಉಚಿತ. ಈಗ ಒಂದು ನಿಮಿಷ ಸಾಕು, ಮುಂದೆ ಒಂದು ರಿಟರ್ನ್ ಉಳಿಯುತ್ತದೆ.', form: 'ಖಾತೆ ರಚಿಸಿ', name: 'ನಿಮ್ಮ ಹೆಸರು', email: 'ಇಮೇಲ್', password: 'ಪಾಸ್‌ವರ್ಡ್',
    noName: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಹೆಸರು ತಿಳಿಸಿ.', badEmail: 'ಸರಿಯಾದ ಇಮೇಲ್ ವಿಳಾಸ ನಮೂದಿಸಿ.', shortPw: 'ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳನ್ನು ಬಳಸಿ.',
    weakPw: 'ಕನಿಷ್ಠ ಒಂದು ಅಕ್ಷರ ಮತ್ತು ಒಂದು ಅಂಕಿ ಬಳಸಿ.', noPromise: 'ಮುಂದುವರಿಯಲು ಗೌಪ್ಯತಾ ಭರವಸೆಯನ್ನು ಒಪ್ಪಿಕೊಳ್ಳಿ.',
    promise: '<b>ನನ್ನ ಗೌಪ್ಯತಾ ಭರವಸೆ:</b> ಅಳತೆಯ ನಂತರ ಫೋಟೋಗಳನ್ನು ಅಳಿಸಲಾಗುತ್ತದೆ, ನಾನು ಅನುಮತಿಸದ ಹೊರತು ಅಂಗಡಿಗಳು ನನ್ನ ದೇಹದ ಅಳತೆಗಳನ್ನು ನೋಡುವುದಿಲ್ಲ, ಯಾವಾಗ ಬೇಕಾದರೂ ಎಲ್ಲವನ್ನೂ ಅಳಿಸಬಹುದು. ನನಗೆ 18 ಅಥವಾ ಹೆಚ್ಚು ವಯಸ್ಸು, ನಿಯಮಗಳನ್ನು ಒಪ್ಪುತ್ತೇನೆ.',
    read: '<privacy>ಗೌಪ್ಯತಾ ನೀತಿ</privacy> ಮತ್ತು <terms>ಬಳಕೆಯ ನಿಯಮಗಳು</terms> ಓದಿ.', english: '(ಸದ್ಯಕ್ಕೆ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಮಾತ್ರ)', submit: 'ನನ್ನ ಪ್ರೊಫೈಲ್ ರಚಿಸಿ', have: 'ಈಗಾಗಲೇ ಖಾತೆ ಇದೆಯೇ?' },
  ml: { titleBrand: 'നിങ്ങളുടെ FitVerse അക്കൗണ്ട് ഉണ്ടാക്കുക', title: 'നിങ്ങളുടെ ഫിറ്റ് പ്രൊഫൈൽ ഉണ്ടാക്കുക',
    leadBrand: 'ആദ്യം നിങ്ങളുടെ സ്വന്തം അക്കൗണ്ട്; പിന്നെ ബ്രാൻഡ്. ബ്രാൻഡ് ചേർക്കുമ്പോൾ ട്രയൽ തുടങ്ങും.',
    lead: 'ഷോപ്പർമാർക്ക് സൗജന്യം. ഇപ്പോൾ ഒരു മിനിറ്റ് മതി, പിന്നീട് ഒരു റിട്ടേൺ ഒഴിവാകും.', form: 'അക്കൗണ്ട് ഉണ്ടാക്കുക', name: 'നിങ്ങളുടെ പേര്', email: 'ഇമെയിൽ', password: 'പാസ്‌വേഡ്',
    noName: 'ദയവായി നിങ്ങളുടെ പേര് പറയൂ.', badEmail: 'ശരിയായ ഇമെയിൽ വിലാസം നൽകുക.', shortPw: 'കുറഞ്ഞത് 8 അക്ഷരങ്ങൾ ഉപയോഗിക്കുക.',
    weakPw: 'കുറഞ്ഞത് ഒരു അക്ഷരവും ഒരു അക്കവും ഉപയോഗിക്കുക.', noPromise: 'തുടരാൻ സ്വകാര്യതാ ഉറപ്പ് അംഗീകരിക്കുക.',
    promise: '<b>എന്റെ സ്വകാര്യതാ ഉറപ്പ്:</b> അളന്നശേഷം ഫോട്ടോകൾ നീക്കം ചെയ്യും, ഞാൻ അനുവദിക്കാതെ കടകൾ എന്റെ ശരീര അളവുകൾ കാണില്ല, എപ്പോൾ വേണമെങ്കിലും എല്ലാം നീക്കം ചെയ്യാം. എനിക്ക് 18 വയസ്സോ അതിൽ കൂടുതലോ ഉണ്ട്, നിബന്ധനകൾ അംഗീകരിക്കുന്നു.',
    read: '<privacy>സ്വകാര്യതാ നയം</privacy>, <terms>ഉപയോഗ നിബന്ധനകൾ</terms> വായിക്കുക.', english: '(ഇപ്പോൾ ഇംഗ്ലീഷിൽ മാത്രം)', submit: 'എന്റെ പ്രൊഫൈൽ ഉണ്ടാക്കുക', have: 'ഇതിനകം അക്കൗണ്ട് ഉണ്ടോ?' },
})

export default function Join() {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const forBrand = params.get('for') === 'brand'
  const signup = useSignup()
  const [form, setForm] = useState({ name: '', email: '', password: '', acceptPrivacy: false })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const t = useT(W)
  const c = useCommon()

  function validate() {
    const e: Record<string, string> = {}
    if (!form.name.trim()) e.name = t('noName')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = t('badEmail')
    if (form.password.length < 8) e.password = t('shortPw')
    else if (!/\p{L}/u.test(form.password) || !/\d/.test(form.password)) e.password = t('weakPw')
    if (!form.acceptPrivacy) e.acceptPrivacy = t('noPromise')
    return e
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault()
    setFormError('')
    const e = validate()
    setErrors(e)
    if (Object.keys(e).length) return
    try {
      await signup.mutateAsync(form)
      nav(forBrand ? '/brand' : '/studio?welcome=1')
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields)
        if (!Object.keys(err.fields).length) setFormError(err.message)
      }
    }
  }

  const set = (k: keyof typeof form) => (ev: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [k]: k === 'acceptPrivacy' ? ev.target.checked : ev.target.value }))
    if (errors[k]) setErrors((e) => ({ ...e, [k]: '' }))
  }

  return (
    <AuthShell title={forBrand ? t('titleBrand') : t('title')} lead={forBrand ? t('leadBrand') : t('lead')}>
      <form onSubmit={submit} noValidate className="grid gap-4" aria-label={t('form')}>
        <Field label={t('name')} name="name" autoComplete="name" value={form.name} onChange={set('name')} error={errors.name} />
        <Field label={t('email')} name="email" type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set('email')} error={errors.email} />
        <Field label={t('password')} name="password" type="password" autoComplete="new-password" value={form.password} onChange={set('password')} error={errors.password} hint={<StrengthMeter password={form.password} />} />

        <label className={cn('group mt-1 flex cursor-pointer gap-4 rounded-2xl border-2 p-4 transition-colors', errors.acceptPrivacy ? 'border-kumkum' : form.acceptPrivacy ? 'border-ideal bg-ideal/5' : 'border-sand hover:border-ink/30')}>
          <input type="checkbox" name="acceptPrivacy" checked={form.acceptPrivacy} onChange={set('acceptPrivacy')} className="peer sr-only" />
          <span className="relative mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg border-2 border-ink/30 bg-paper transition-colors peer-checked:border-ideal peer-checked:bg-ideal peer-focus-visible:outline peer-focus-visible:outline-[2.5px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-marigold">
            <motion.svg viewBox="0 0 24 24" className="size-5" initial={false} animate={{ opacity: form.acceptPrivacy ? 1 : 0 }}>
              <motion.path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" initial={false} animate={{ pathLength: form.acceptPrivacy ? 1 : 0 }} transition={{ duration: 0.3 }} />
            </motion.svg>
          </span>
          <span className="text-[15px] leading-snug">
            {t.rich('promise', { b: (x) => <strong>{x}</strong> })}
          </span>
        </label>
        <p className="-mt-2 px-1 text-sm text-muted">
          {t.rich('read', {
            privacy: (x) => <Link to="/privacy" target="_blank" className="font-semibold text-ink underline decoration-marigold decoration-2 underline-offset-4">{x}</Link>,
            terms: (x) => <Link to="/terms" target="_blank" className="font-semibold text-ink underline decoration-marigold decoration-2 underline-offset-4">{x}</Link>,
          })} {t('english')}
        </p>
        {errors.acceptPrivacy && <p className="-mt-2 px-1 text-sm font-semibold text-kumkum-deep">{errors.acceptPrivacy}</p>}

        {formError && <p role="alert" className="rounded-2xl bg-kumkum/10 p-4 text-sm font-semibold text-kumkum-deep">{formError}</p>}
        <DepthButton type="submit" busy={signup.isPending} className="mt-2">{t('submit')}</DepthButton>
        <p className="text-center text-muted">
          {t('have')} <Link to="/signin" state={forBrand ? { from: '/brand' } : undefined} className="font-bold text-ink underline decoration-marigold decoration-2 underline-offset-4 hover:decoration-kumkum">{c('signIn')}</Link>
        </p>
      </form>
    </AuthShell>
  )
}
