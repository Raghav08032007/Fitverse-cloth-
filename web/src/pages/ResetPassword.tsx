import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { MailCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { DepthButton } from '../components/buttons/DepthButton'
import { Field } from '../components/Field'
import { ApiError, api } from '../lib/api'
import { useCommon, useT, words } from '../lib/i18n'
import { AuthShell } from './AuthShell'

const W = words({
  en: { needEmail: 'Enter the email you signed up with.', forgotTitle: 'Forgot your password?', forgotLead: "We'll email you a link to choose a new one.",
    inbox: 'Check your inbox', sent: "If <b>{email}</b> has a FitVerse account, a link is on its way. It works for 30 minutes. Don't see it? Look in spam or promotions.",
    backToSignIn: 'Back to sign in', forgotForm: 'Forgot password', email: 'Email', emailMe: 'Email me a link', remembered: 'Remembered it?',
    incomplete: "This link isn't complete. Ask for a new one.", rule: 'At least 8 characters, with a letter and a number.', resetTitle: 'Choose a new password',
    resetLead: "You'll be signed out on your other devices.", newLink: 'Get a new link', newPw: 'New password', saveSignIn: 'Save and sign in' },
  ta: { needEmail: 'பதிவு செய்த மின்னஞ்சலை உள்ளிடவும்.', forgotTitle: 'கடவுச்சொல் மறந்துவிட்டதா?', forgotLead: 'புதிய கடவுச்சொல்லைத் தேர்ந்தெடுக்க ஓர் இணைப்பை மின்னஞ்சலில் அனுப்புவோம்.',
    inbox: 'உங்கள் இன்பாக்ஸைப் பாருங்கள்', sent: '<b>{email}</b>-க்கு FitVerse கணக்கு இருந்தால், இணைப்பு வந்துகொண்டிருக்கிறது. அது 30 நிமிடங்கள் வேலை செய்யும். காணவில்லையா? ஸ்பேம் அல்லது ப்ரமோஷன்ஸ் பகுதியில் பாருங்கள்.',
    backToSignIn: 'உள்நுழைவுக்குத் திரும்பு', forgotForm: 'கடவுச்சொல் மறந்தது', email: 'மின்னஞ்சல்', emailMe: 'இணைப்பை அனுப்பு', remembered: 'நினைவுக்கு வந்ததா?',
    incomplete: 'இந்த இணைப்பு முழுமையாக இல்லை. புதிய இணைப்பைக் கேளுங்கள்.', rule: 'குறைந்தது 8 எழுத்துகள், ஓர் எழுத்தும் ஓர் எண்ணும் உட்பட.', resetTitle: 'புதிய கடவுச்சொல்லைத் தேர்ந்தெடுங்கள்',
    resetLead: 'உங்கள் மற்ற சாதனங்களிலிருந்து வெளியேற்றப்படுவீர்கள்.', newLink: 'புதிய இணைப்பைப் பெறு', newPw: 'புதிய கடவுச்சொல்', saveSignIn: 'சேமித்து உள்நுழை' },
  hi: { needEmail: 'वह ईमेल लिखें जिससे आपने साइन अप किया था।', forgotTitle: 'पासवर्ड भूल गए?', forgotLead: 'नया पासवर्ड चुनने का लिंक हम आपको ईमेल करेंगे।',
    inbox: 'अपना इनबॉक्स देखें', sent: 'अगर <b>{email}</b> का FitVerse खाता है, तो लिंक आ रहा है। यह 30 मिनट तक काम करेगा। नहीं दिखा? स्पैम या प्रमोशन्स में देखें।',
    backToSignIn: 'साइन इन पर वापस', forgotForm: 'पासवर्ड भूल गए', email: 'ईमेल', emailMe: 'मुझे लिंक ईमेल करें', remembered: 'याद आ गया?',
    incomplete: 'यह लिंक अधूरा है। नया लिंक मँगवाएँ।', rule: 'कम से कम 8 अक्षर, जिनमें एक अक्षर और एक अंक हो।', resetTitle: 'नया पासवर्ड चुनें',
    resetLead: 'आपके दूसरे डिवाइस से आपको साइन आउट कर दिया जाएगा।', newLink: 'नया लिंक पाएँ', newPw: 'नया पासवर्ड', saveSignIn: 'सेव करें और साइन इन करें' },
  te: { needEmail: 'మీరు సైన్ అప్ చేసిన ఈమెయిల్ ఇవ్వండి.', forgotTitle: 'పాస్‌వర్డ్ మర్చిపోయారా?', forgotLead: 'కొత్తది ఎంచుకోవడానికి మీకు ఒక లింక్ ఈమెయిల్ చేస్తాము.',
    inbox: 'మీ ఇన్‌బాక్స్ చూడండి', sent: '<b>{email}</b>కు FitVerse ఖాతా ఉంటే, లింక్ వస్తోంది. అది 30 నిమిషాలు పనిచేస్తుంది. కనిపించలేదా? స్పామ్ లేదా ప్రమోషన్స్‌లో చూడండి.',
    backToSignIn: 'సైన్ ఇన్‌కు తిరిగి వెళ్ళండి', forgotForm: 'పాస్‌వర్డ్ మర్చిపోయారు', email: 'ఈమెయిల్', emailMe: 'నాకు లింక్ పంపండి', remembered: 'గుర్తొచ్చిందా?',
    incomplete: 'ఈ లింక్ పూర్తిగా లేదు. కొత్తది అడగండి.', rule: 'కనీసం 8 అక్షరాలు, ఒక అక్షరం, ఒక అంకెతో.', resetTitle: 'కొత్త పాస్‌వర్డ్ ఎంచుకోండి',
    resetLead: 'మీ ఇతర పరికరాల్లో సైన్ అవుట్ అవుతారు.', newLink: 'కొత్త లింక్ పొందండి', newPw: 'కొత్త పాస్‌వర్డ్', saveSignIn: 'సేవ్ చేసి సైన్ ఇన్ చేయండి' },
  kn: { needEmail: 'ನೀವು ಸೈನ್ ಅಪ್ ಮಾಡಿದ ಇಮೇಲ್ ನಮೂದಿಸಿ.', forgotTitle: 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆತಿರಾ?', forgotLead: 'ಹೊಸದನ್ನು ಆಯ್ಕೆಮಾಡಲು ನಿಮಗೆ ಒಂದು ಲಿಂಕ್ ಇಮೇಲ್ ಮಾಡುತ್ತೇವೆ.',
    inbox: 'ನಿಮ್ಮ ಇನ್‌ಬಾಕ್ಸ್ ನೋಡಿ', sent: '<b>{email}</b>ಗೆ FitVerse ಖಾತೆ ಇದ್ದರೆ, ಲಿಂಕ್ ಬರುತ್ತಿದೆ. ಅದು 30 ನಿಮಿಷ ಕೆಲಸ ಮಾಡುತ್ತದೆ. ಕಾಣುತ್ತಿಲ್ಲವೇ? ಸ್ಪ್ಯಾಮ್ ಅಥವಾ ಪ್ರಮೋಷನ್ಸ್‌ನಲ್ಲಿ ನೋಡಿ.',
    backToSignIn: 'ಸೈನ್ ಇನ್‌ಗೆ ಹಿಂತಿರುಗಿ', forgotForm: 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆತಿದೆ', email: 'ಇಮೇಲ್', emailMe: 'ನನಗೆ ಲಿಂಕ್ ಕಳುಹಿಸಿ', remembered: 'ನೆನಪಾಯಿತೇ?',
    incomplete: 'ಈ ಲಿಂಕ್ ಪೂರ್ಣವಾಗಿಲ್ಲ. ಹೊಸದನ್ನು ಕೇಳಿ.', rule: 'ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳು, ಒಂದು ಅಕ್ಷರ ಮತ್ತು ಒಂದು ಅಂಕಿಯೊಂದಿಗೆ.', resetTitle: 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಆಯ್ಕೆಮಾಡಿ',
    resetLead: 'ನಿಮ್ಮ ಇತರ ಸಾಧನಗಳಲ್ಲಿ ಸೈನ್ ಔಟ್ ಆಗುತ್ತೀರಿ.', newLink: 'ಹೊಸ ಲಿಂಕ್ ಪಡೆಯಿರಿ', newPw: 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್', saveSignIn: 'ಉಳಿಸಿ ಸೈನ್ ಇನ್ ಮಾಡಿ' },
  ml: { needEmail: 'നിങ്ങൾ സൈൻ അപ്പ് ചെയ്ത ഇമെയിൽ നൽകുക.', forgotTitle: 'പാസ്‌വേഡ് മറന്നോ?', forgotLead: 'പുതിയത് തിരഞ്ഞെടുക്കാൻ ഒരു ലിങ്ക് ഞങ്ങൾ ഇമെയിൽ ചെയ്യാം.',
    inbox: 'ഇൻബോക്സ് നോക്കുക', sent: '<b>{email}</b>-ന് FitVerse അക്കൗണ്ട് ഉണ്ടെങ്കിൽ, ലിങ്ക് വരുന്നുണ്ട്. അത് 30 മിനിറ്റ് പ്രവർത്തിക്കും. കാണുന്നില്ലേ? സ്പാമിലോ പ്രൊമോഷൻസിലോ നോക്കുക.',
    backToSignIn: 'സൈൻ ഇന്നിലേക്ക് മടങ്ങുക', forgotForm: 'പാസ്‌വേഡ് മറന്നു', email: 'ഇമെയിൽ', emailMe: 'എനിക്ക് ലിങ്ക് അയയ്ക്കുക', remembered: 'ഓർമ്മ വന്നോ?',
    incomplete: 'ഈ ലിങ്ക് പൂർണ്ണമല്ല. പുതിയത് ആവശ്യപ്പെടുക.', rule: 'കുറഞ്ഞത് 8 അക്ഷരങ്ങൾ, ഒരു അക്ഷരവും ഒരു അക്കവും സഹിതം.', resetTitle: 'പുതിയ പാസ്‌വേഡ് തിരഞ്ഞെടുക്കുക',
    resetLead: 'നിങ്ങളുടെ മറ്റ് ഉപകരണങ്ങളിൽ സൈൻ ഔട്ട് ആകും.', newLink: 'പുതിയ ലിങ്ക് നേടുക', newPw: 'പുതിയ പാസ്‌വേഡ്', saveSignIn: 'സേവ് ചെയ്ത് സൈൻ ഇൻ ചെയ്യുക' },
})

const linkCls = 'font-bold text-ink underline decoration-marigold decoration-2 underline-offset-4 hover:decoration-kumkum'

/** /forgot-password: ask for a reset link by email. */
export function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const ask = useMutation({ mutationFn: () => api.forgot(email.trim()) })
  const t = useT(W)
  const c = useCommon()

  async function submit(ev: React.FormEvent) {
    ev.preventDefault()
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError(t('needEmail'))
    setError('')
    try { await ask.mutateAsync() } catch (e) { setError(e instanceof ApiError ? e.message : c('error')) }
  }

  return (
    <AuthShell title={t('forgotTitle')} lead={t('forgotLead')}>
      <AnimatePresence mode="wait">
        {ask.isSuccess ? (
          <motion.div key="sent" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="grid gap-4 text-center" data-testid="forgot-sent">
            <motion.div initial={{ scale: 0.6, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 16 }}
              className="mx-auto grid size-20 place-items-center rounded-[28px] bg-marigold text-ink shadow-[0_6px_0_#b8780c]"><MailCheck className="size-9" aria-hidden /></motion.div>
            <p className="text-lg font-semibold">{t('inbox')}</p>
            <p className="text-muted">{t.rich('sent', { b: (x) => <b className="text-ink">{x}</b> }, { email: email.trim() })}</p>
            <p><Link to="/signin" className={linkCls}>{t('backToSignIn')}</Link></p>
          </motion.div>
        ) : (
          <motion.form key="form" exit={{ opacity: 0, y: -8 }} onSubmit={submit} noValidate className="grid gap-4" aria-label={t('forgotForm')}>
            <Field label={t('email')} name="email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => { setEmail(e.target.value); setError('') }} error={error} />
            <DepthButton type="submit" busy={ask.isPending} className="mt-2">{t('emailMe')}</DepthButton>
            <p className="text-center text-muted">{t('remembered')} <Link to="/signin" className={linkCls}>{c('signIn')}</Link></p>
          </motion.form>
        )}
      </AnimatePresence>
    </AuthShell>
  )
}

/** /reset-password?token=…: choose a new password from the emailed link. */
export default function ResetPassword() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const nav = useNavigate()
  const qc = useQueryClient()
  const [pw, setPw] = useState('')
  const t = useT(W)
  const [fieldError, setFieldError] = useState('')
  const wordsIn = (k: 'incomplete') => t(k)
  const [linkError, setLinkError] = useState(token ? '' : wordsIn('incomplete'))
  const reset = useMutation({ mutationFn: () => api.reset(token, pw) })

  async function submit(ev: React.FormEvent) {
    ev.preventDefault()
    if (pw.length < 8 || !/\p{L}/u.test(pw) || !/\d/.test(pw)) return setFieldError(t('rule'))
    try {
      const d = await reset.mutateAsync()
      qc.setQueryData(['me'], d.user)
      nav('/studio', { replace: true })
    } catch (e) {
      if (e instanceof ApiError && e.fields.password) setFieldError(e.fields.password)
      else setLinkError(e instanceof ApiError ? e.message : t('incomplete'))
    }
  }

  return (
    <AuthShell title={t('resetTitle')} lead={t('resetLead')}>
      {linkError ? (
        <div className="grid gap-4 text-center" data-testid="reset-bad">
          <p role="alert" className="rounded-2xl bg-kumkum/10 p-4 font-semibold text-kumkum-deep">{linkError}</p>
          <p><Link to="/forgot-password" className={linkCls}>{t('newLink')}</Link></p>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="grid gap-4" aria-label={t('resetTitle')}>
          <Field label={t('newPw')} name="password" type="password" autoComplete="new-password" value={pw} onChange={(e) => { setPw(e.target.value); setFieldError('') }} error={fieldError}
            hint={t('rule')} />
          <DepthButton type="submit" busy={reset.isPending} className="mt-2">{t('saveSignIn')}</DepthButton>
        </form>
      )}
    </AuthShell>
  )
}
