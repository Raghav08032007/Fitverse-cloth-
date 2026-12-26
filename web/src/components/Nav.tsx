import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { firstName, useMe } from '../lib/auth'
import { cn } from '../lib/cn'
import { useCommon, useT, words } from '../lib/i18n'
import { LanguageSwitch } from './LanguageSwitch'
import { Logo } from './Logo'

const W = words({
  en: { trial: 'Trial Room', lens: 'Lens', wardrobe: 'Wardrobe', trends: 'Trend Board', tailors: 'Tailors', brands: 'For brands',
    how: 'How it works', fitMap: 'Fit map', privacy: 'Privacy', studio: "{name}'s studio", openMenu: 'Open menu', closeMenu: 'Close menu',
    openStudio: 'Open your studio' },
  ta: { trial: 'டிரையல் ரூம்', lens: 'லென்ஸ்', wardrobe: 'அலமாரி', trends: 'டிரெண்டுகள்', tailors: 'டெய்லர்கள்', brands: 'பிராண்டுகள்',
    how: 'எப்படி வேலை செய்கிறது', fitMap: 'ஃபிட் வரைபடம்', privacy: 'தனியுரிமை', studio: 'என் ஸ்டுடியோ', openMenu: 'மெனுவைத் திற', closeMenu: 'மெனுவை மூடு',
    openStudio: 'உங்கள் ஸ்டுடியோவைத் திறக்கவும்' },
  hi: { trial: 'ट्रायल रूम', lens: 'लेंस', wardrobe: 'अलमारी', trends: 'ट्रेंड बोर्ड', tailors: 'दर्ज़ी', brands: 'ब्रांड्स के लिए',
    how: 'यह कैसे काम करता है', fitMap: 'फ़िट मैप', privacy: 'निजता', studio: '{name} का स्टूडियो', openMenu: 'मेन्यू खोलें', closeMenu: 'मेन्यू बंद करें',
    openStudio: 'अपना स्टूडियो खोलें' },
  te: { trial: 'ట్రయల్ రూమ్', lens: 'లెన్స్', wardrobe: 'వార్డ్‌రోబ్', trends: 'ట్రెండ్‌లు', tailors: 'దర్జీలు', brands: 'బ్రాండ్‌లు',
    how: 'ఇది ఎలా పనిచేస్తుంది', fitMap: 'ఫిట్ మ్యాప్', privacy: 'గోప్యత', studio: 'నా స్టూడియో', openMenu: 'మెనూ తెరవండి', closeMenu: 'మెనూ మూసివేయండి',
    openStudio: 'మీ స్టూడియో తెరవండి' },
  kn: { trial: 'ಟ್ರಯಲ್ ರೂಮ್', lens: 'ಲೆನ್ಸ್', wardrobe: 'ವಾರ್ಡ್‌ರೋಬ್', trends: 'ಟ್ರೆಂಡ್‌ಗಳು', tailors: 'ದರ್ಜಿಗಳು', brands: 'ಬ್ರ್ಯಾಂಡ್‌ಗಳು',
    how: 'ಇದು ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ', fitMap: 'ಫಿಟ್ ಮ್ಯಾಪ್', privacy: 'ಗೌಪ್ಯತೆ', studio: 'ನನ್ನ ಸ್ಟುಡಿಯೋ', openMenu: 'ಮೆನು ತೆರೆಯಿರಿ', closeMenu: 'ಮೆನು ಮುಚ್ಚಿ',
    openStudio: 'ನಿಮ್ಮ ಸ್ಟುಡಿಯೋ ತೆರೆಯಿರಿ' },
  ml: { trial: 'ട്രയൽ റൂം', lens: 'ലെൻസ്', wardrobe: 'വാർഡ്രോബ്', trends: 'ട്രെൻഡുകൾ', tailors: 'ടെയ്‌ലർമാർ', brands: 'ബ്രാൻഡുകൾ',
    how: 'ഇത് എങ്ങനെ പ്രവർത്തിക്കുന്നു', fitMap: 'ഫിറ്റ് മാപ്പ്', privacy: 'സ്വകാര്യത', studio: 'എന്റെ സ്റ്റുഡിയോ', openMenu: 'മെനു തുറക്കുക', closeMenu: 'മെനു അടയ്ക്കുക',
    openStudio: 'നിങ്ങളുടെ സ്റ്റുഡിയോ തുറക്കുക' },
})

const LINKS = [
  { href: '/trial-room', label: 'trial' },
  { href: '/lens', label: 'lens' },
  { href: '/studio/wardrobe', label: 'wardrobe' },
  { href: '/trends', label: 'trends' },
  { href: '/tailors', label: 'tailors' },
  { href: '/for-brands', label: 'brands' },
  { href: '#how', label: 'how' },
  { href: '#fit-map', label: 'fitMap' },
  { href: '#privacy', label: 'privacy' },
] as const

function UnderlineLink({ href, children, light, lang }: { href: string; children: React.ReactNode; light: boolean; lang: string }) {
  const cls = cn('group relative inline-flex min-h-11 items-center whitespace-nowrap font-semibold', lang === 'en' ? 'text-[15px]' : 'text-sm', light ? 'text-ivory/85 hover:text-ivory' : 'text-ink/75 hover:text-ink')
  const line = <span className="absolute inset-x-0 bottom-2 h-[2px] origin-left scale-x-0 bg-marigold transition-transform duration-300 ease-[var(--ease-out-soft)] group-hover:scale-x-100" />
  return href.startsWith('/')
    ? <Link to={href} className={cls}>{children}{line}</Link>
    : <a href={href} className={cls}>{children}{line}</a>
}

export function Nav() {
  const { data: me } = useMe()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const onLanding = pathname === '/'
  const [scrolled, setScrolled] = useState(false)
  const [moved, setMoved] = useState(false)
  const [open, setOpen] = useState(false)
  const t = useT(W)
  const c = useCommon()

  useEffect(() => {
    const on = () => { setScrolled(window.scrollY > window.innerHeight * 0.7); setMoved(window.scrollY > 4) }
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  useEffect(() => setOpen(false), [pathname])

  // Menu words in the Indian languages run longer: the full menu bar needs a wider screen before it fits
  const wide = t.lang === 'en' ? { show: 'lg:flex', hide: 'lg:hidden' } : { show: 'xl:flex', hide: 'xl:hidden' }
  const darkPage = onLanding || pathname === '/trial-room' || pathname === '/lens' || pathname.startsWith('/guides/') || pathname.startsWith('/place/') || pathname.startsWith('/room')
  const light = darkPage && !scrolled && !open
  return (
    // On dark pages the bar is clear at the very top, then dark glass as soon as the page moves, so
    // nothing scrolled under it shows through the logo and links
    <header data-testid="site-header" className={cn('fixed inset-x-0 top-0 z-50 transition-[background,box-shadow] duration-300 print:hidden',
      !light ? 'bg-paper/85 shadow-[0_1px_0_rgb(22_18_15/.08)] backdrop-blur-xl' : moved && 'bg-[#16120f]/85 shadow-[0_1px_0_rgb(255_255_255/.07),0_12px_30px_-18px_rgb(0_0_0/.8)] backdrop-blur-xl')}>
      <nav className="wrap flex h-[72px] items-center justify-between" aria-label="Main">
        <Logo tone={light ? 'light' : 'dark'} />
        <div className={cn('hidden items-center', wide.show, t.lang === 'en' ? 'gap-5 xl:gap-8' : 'gap-5')}>
          {(onLanding ? LINKS : LINKS.slice(0, 6)).map((l) => <UnderlineLink key={l.href} href={l.href} light={light} lang={t.lang}>{t(l.label)}</UnderlineLink>)}
        </div>
        <div className={cn('hidden shrink-0 items-center gap-3 whitespace-nowrap', wide.show)}>
          <LanguageSwitch light={light} compact />
          {me?.isAdmin && (
            <Link to="/admin" data-testid="nav-admin" className={cn('inline-flex min-h-11 items-center rounded-full px-4 text-sm font-bold ring-2 transition-transform hover:-translate-y-0.5', light ? 'text-ivory ring-ivory/30' : 'text-ink ring-ink/15')}>Admin</Link>
          )}
          {me ? (
            <Link to="/studio" className={cn('inline-flex min-h-11 items-center gap-2 rounded-full py-1.5 pl-1.5 pr-4 text-sm font-bold transition-transform hover:-translate-y-0.5 active:translate-y-0', light ? 'bg-ivory/10 text-ivory' : 'bg-ink text-ivory')}>
              <span className="grid size-8 place-items-center rounded-full bg-marigold font-display text-ink">{me.name[0]?.toUpperCase()}</span>
              <span className="max-w-[11rem] truncate">{t('studio', { name: firstName(me) })}</span>
            </Link>
          ) : (
            <>
              <Link to="/signin" className={cn('min-h-11 px-3 text-[15px] font-semibold leading-[44px]', light ? 'text-ivory' : 'text-ink')}>{c('signIn')}</Link>
              <Link to="/join" className="inline-flex min-h-11 items-center rounded-full bg-marigold px-5 text-sm font-bold text-ink transition-transform duration-200 ease-[var(--ease-spring)] hover:-translate-y-0.5 hover:rotate-[-1.5deg] active:translate-y-0 active:scale-95">
                {c('join')}
              </Link>
            </>
          )}
        </div>
        <button
          type="button"
          className={cn('relative grid size-11 place-items-center rounded-full', wide.hide, light ? 'text-ivory' : 'text-ink')}
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? t('closeMenu') : t('openMenu')}
          onClick={() => setOpen((o) => !o)}
        >
          <span className={cn('absolute h-0.5 w-6 rounded bg-current transition-transform duration-300', open ? 'rotate-45' : '-translate-y-1.5')} />
          <span className={cn('absolute h-0.5 w-6 rounded bg-current transition-transform duration-300', open ? '-rotate-45' : 'translate-y-1.5')} />
        </button>
      </nav>
      <AnimatePresence>
        {open && (
          <motion.div
            id="mobile-menu"
            initial={{ clipPath: 'circle(0% at 92% 4%)' }}
            animate={{ clipPath: 'circle(150% at 92% 4%)' }}
            exit={{ clipPath: 'circle(0% at 92% 4%)' }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className={cn('fixed inset-0 top-[72px] overflow-y-auto overscroll-contain bg-paper pb-10', wide.hide)}
          >
            <div className="wrap flex flex-col gap-2 pt-8">
              <LanguageSwitch className="mb-4 self-start" />
              {(onLanding ? LINKS : LINKS.slice(0, 6)).map((l, i) => (
                <motion.a key={l.href} href={l.href} onClick={(e) => { if (l.href.startsWith('/')) { e.preventDefault(); navigate(l.href) } setOpen(false) }} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.05 }} className={cn('min-h-14 font-display leading-[56px]', t.lang === 'en' ? 'text-4xl' : 'text-3xl')}>
                  {t(l.label)}
                </motion.a>
              ))}
              <div className="mt-8 grid gap-3">
                {me ? (
                  <>
                    <Link to="/studio" className="grid min-h-14 place-items-center rounded-full bg-ink font-bold text-ivory">{t('openStudio')}</Link>
                    {me.isAdmin && <Link to="/admin" className="grid min-h-14 place-items-center rounded-full border border-ink/15 font-bold">Admin console</Link>}
                  </>
                ) : (
                  <>
                    <Link to="/join" className="grid min-h-14 place-items-center rounded-full bg-marigold font-bold text-ink">{c('join')}</Link>
                    <Link to="/signin" className="grid min-h-14 place-items-center rounded-full border border-ink/15 font-bold">{c('signIn')}</Link>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}
