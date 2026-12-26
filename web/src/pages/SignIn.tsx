import { motion, useAnimationControls } from 'motion/react'
import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { DepthButton } from '../components/buttons/DepthButton'
import { Field } from '../components/Field'
import { ApiError } from '../lib/api'
import { useLogin } from '../lib/auth'
import { useCommon, useT, words } from '../lib/i18n'
import { AuthShell } from './AuthShell'

const W = words({
  en: { title: 'Welcome back', lead: 'Sign in to your fit studio.', email: 'Email', password: 'Password', noEmail: 'Enter your email.',
    noPassword: 'Enter your password.', forgot: 'Forgot password?', newHere: 'New here?', create: 'Create a profile' },
  ta: { title: 'மீண்டும் வருக', lead: 'உங்கள் ஃபிட் ஸ்டுடியோவில் உள்நுழையுங்கள்.', email: 'மின்னஞ்சல்', password: 'கடவுச்சொல்', noEmail: 'உங்கள் மின்னஞ்சலை உள்ளிடவும்.',
    noPassword: 'உங்கள் கடவுச்சொல்லை உள்ளிடவும்.', forgot: 'கடவுச்சொல் மறந்துவிட்டதா?', newHere: 'புதியவரா?', create: 'சுயவிவரம் உருவாக்குங்கள்' },
  hi: { title: 'फिर से स्वागत है', lead: 'अपने फ़िट स्टूडियो में साइन इन करें।', email: 'ईमेल', password: 'पासवर्ड', noEmail: 'अपना ईमेल लिखें।',
    noPassword: 'अपना पासवर्ड लिखें।', forgot: 'पासवर्ड भूल गए?', newHere: 'पहली बार आए हैं?', create: 'प्रोफ़ाइल बनाएँ' },
  te: { title: 'మళ్ళీ స్వాగతం', lead: 'మీ ఫిట్ స్టూడియోకి సైన్ ఇన్ చేయండి.', email: 'ఈమెయిల్', password: 'పాస్‌వర్డ్', noEmail: 'మీ ఈమెయిల్ ఇవ్వండి.',
    noPassword: 'మీ పాస్‌వర్డ్ ఇవ్వండి.', forgot: 'పాస్‌వర్డ్ మర్చిపోయారా?', newHere: 'కొత్తగా వచ్చారా?', create: 'ప్రొఫైల్ సృష్టించండి' },
  kn: { title: 'ಮರಳಿ ಸ್ವಾಗತ', lead: 'ನಿಮ್ಮ ಫಿಟ್ ಸ್ಟುಡಿಯೋಗೆ ಸೈನ್ ಇನ್ ಮಾಡಿ.', email: 'ಇಮೇಲ್', password: 'ಪಾಸ್‌ವರ್ಡ್', noEmail: 'ನಿಮ್ಮ ಇಮೇಲ್ ನಮೂದಿಸಿ.',
    noPassword: 'ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ನಮೂದಿಸಿ.', forgot: 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆತಿರಾ?', newHere: 'ಹೊಸಬರೇ?', create: 'ಪ್ರೊಫೈಲ್ ರಚಿಸಿ' },
  ml: { title: 'വീണ്ടും സ്വാഗതം', lead: 'നിങ്ങളുടെ ഫിറ്റ് സ്റ്റുഡിയോയിലേക്ക് സൈൻ ഇൻ ചെയ്യുക.', email: 'ഇമെയിൽ', password: 'പാസ്‌വേഡ്', noEmail: 'നിങ്ങളുടെ ഇമെയിൽ നൽകുക.',
    noPassword: 'നിങ്ങളുടെ പാസ്‌വേഡ് നൽകുക.', forgot: 'പാസ്‌വേഡ് മറന്നോ?', newHere: 'പുതിയ ആളാണോ?', create: 'പ്രൊഫൈൽ ഉണ്ടാക്കുക' },
})

export default function SignIn() {
  const nav = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/studio'
  const login = useLogin()
  const shake = useAnimationControls()
  const [form, setForm] = useState({ email: '', password: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const t = useT(W)
  const c = useCommon()

  async function submit(ev: React.FormEvent) {
    ev.preventDefault()
    setFormError('')
    const e: Record<string, string> = {}
    if (!form.email.trim()) e.email = t('noEmail')
    if (!form.password) e.password = t('noPassword')
    setErrors(e)
    if (Object.keys(e).length) return
    try {
      await login.mutateAsync(form)
      nav(from, { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        if (Object.keys(err.fields).length) setErrors(err.fields)
        else setFormError(err.message)
        shake.start({ x: [0, -10, 10, -6, 6, 0], transition: { duration: 0.45 } })
      }
    }
  }

  const set = (k: keyof typeof form) => (ev: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [k]: ev.target.value }))
    setErrors((e) => ({ ...e, [k]: '' }))
  }

  return (
    <AuthShell title={t('title')} lead={t('lead')}>
      <motion.form animate={shake} onSubmit={submit} noValidate className="grid gap-4" aria-label={c('signIn')}>
        <Field label={t('email')} name="email" type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set('email')} error={errors.email} />
        <Field label={t('password')} name="password" type="password" autoComplete="current-password" value={form.password} onChange={set('password')} error={errors.password} />
        <Link to="/forgot-password" className="-mt-1 justify-self-end text-sm font-bold text-muted underline decoration-marigold decoration-2 underline-offset-4 hover:text-ink">{t('forgot')}</Link>
        {formError && <p role="alert" className="rounded-2xl bg-kumkum/10 p-4 text-sm font-semibold text-kumkum-deep">{formError}</p>}
        <DepthButton type="submit" busy={login.isPending} className="mt-2">{c('signIn')}</DepthButton>
        <p className="text-center text-muted">
          {t('newHere')} <Link to="/join" className="font-bold text-ink underline decoration-marigold decoration-2 underline-offset-4 hover:decoration-kumkum">{t('create')}</Link>
        </p>
      </motion.form>
    </AuthShell>
  )
}
