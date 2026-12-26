import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect } from 'react'
import { useLocation, useOutlet } from 'react-router'
import { useT, words } from '../lib/i18n'
import { LanguageFromAccount } from './LanguageSwitch'
import { Nav } from './Nav'
import { ReviewMode, WordingLoader } from './WordingReview'

const W = words({ en: { skip: 'Skip to content' }, ta: { skip: 'உள்ளடக்கத்துக்குச் செல்' }, hi: { skip: 'सीधे सामग्री पर जाएँ' },
  te: { skip: 'నేరుగా విషయానికి వెళ్ళండి' }, kn: { skip: 'ನೇರವಾಗಿ ವಿಷಯಕ್ಕೆ ಹೋಗಿ' }, ml: { skip: 'നേരിട്ട് ഉള്ളടക്കത്തിലേക്ക് പോകുക' },
})

/**
 * Every route change plays a curtain: a marigold panel sweeps up over the old page, the
 * new page rises in from below it. Reduced motion gets a plain cross-fade.
 */
export function Layout() {
  const location = useLocation()
  const outlet = useOutlet()
  const reduce = useReducedMotion()
  const t = useT(W)

  useEffect(() => {
    if (!location.hash) window.scrollTo({ top: 0 })
  }, [location.pathname, location.hash])

  return (
    <>
      <a href="#main" className="skip-link">{t('skip')}</a>
      <LanguageFromAccount />
      <WordingLoader />
      <ReviewMode />
      <Nav />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={location.pathname} className="relative">
          <motion.main
            id="main"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.55, delay: reduce ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] } }}
            exit={{ opacity: 0, transition: { duration: 0.2, delay: reduce ? 0 : 0.15 } }}
          >
            {outlet}
          </motion.main>
          {!reduce && (
            <motion.div
              aria-hidden
              className="pointer-events-none fixed inset-0 z-[80] origin-bottom bg-marigold"
              initial={{ scaleY: 1, originY: 0 }}
              animate={{ scaleY: 0, originY: 0, transition: { duration: 0.5, ease: [0.76, 0, 0.24, 1] } }}
              exit={{ scaleY: 1, originY: 1, transition: { duration: 0.38, ease: [0.76, 0, 0.24, 1] } }}
            />
          )}
        </motion.div>
      </AnimatePresence>
    </>
  )
}
