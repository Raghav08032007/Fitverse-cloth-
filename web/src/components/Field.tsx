import { AnimatePresence, motion } from 'motion/react'
import { Eye, EyeOff } from 'lucide-react'
import { useId, useState, type InputHTMLAttributes } from 'react'
import { cn } from '../lib/cn'
import { useCommon } from '../lib/i18n'

/** Text field with a label that floats up on focus, and its error directly underneath. */
export function Field({ label, error, hint, type = 'text', className, ...props }: InputHTMLAttributes<HTMLInputElement> & {
  label: string; error?: string; hint?: React.ReactNode
}) {
  const id = useId()
  const [show, setShow] = useState(false)
  const c = useCommon()
  const isPassword = type === 'password'
  return (
    <div className={className}>
      <div className="group relative">
        <input
          id={id}
          type={isPassword && show ? 'text' : type}
          placeholder=" "
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
          className={cn(
            'peer block min-h-16 w-full rounded-2xl border-2 bg-paper px-5 pb-2 pt-6 text-base font-semibold text-ink outline-none transition-[border-color,box-shadow] duration-200',
            'focus:border-ink focus:shadow-[0_0_0_5px_rgb(240_168_48/.35)]',
            error ? 'border-kumkum' : 'border-sand hover:border-ink/40',
            isPassword && 'pr-14',
          )}
          {...props}
        />
        <label
          htmlFor={id}
          className={cn(
            'pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-base font-medium text-muted transition-all duration-200 ease-[var(--ease-out-soft)]',
            'peer-focus:top-4 peer-focus:text-xs peer-focus:font-bold peer-focus:text-ink peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-xs peer-[:not(:placeholder-shown)]:font-bold',
          )}
        >
          {label}
        </label>
        {isPassword && (
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? c('hidePassword') : c('showPassword')} className="absolute right-2 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-xl text-muted hover:text-ink">
            {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {error ? (
          <motion.p key="e" id={`${id}-err`} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="px-1 pt-2 text-sm font-semibold text-kumkum-deep">
            {error}
          </motion.p>
        ) : hint ? (
          <div key="h" id={`${id}-hint`} className="px-1 pt-2 text-sm text-muted">{hint}</div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

export function passwordStrength(pw: string) {
  let score = 0
  if (pw.length >= 8) score++
  if (/\p{L}/u.test(pw) && /\d/.test(pw)) score++
  if (pw.length >= 12) score++
  if (/[^A-Za-z0-9]/.test(pw) || /[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++
  return score
}

export function StrengthMeter({ password }: { password: string }) {
  const s = passwordStrength(password)
  const c = useCommon()
  const words = [c('pw.0'), c('pw.1'), c('pw.2'), c('pw.3'), c('pw.4')]
  const colors = ['#E0613F', '#E0613F', '#F0A830', '#2E9E6B', '#0F6E6A']
  return (
    <div className="flex items-center gap-3" aria-live="polite">
      <div className="flex flex-1 gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <motion.span key={i} className="h-1.5 flex-1 rounded-full" initial={false} animate={{ backgroundColor: i < s ? colors[s] : '#E9DFD0', scaleY: i < s ? 1 : 0.7 }} />
        ))}
      </div>
      <span className="min-w-36 text-right text-xs font-bold" style={{ color: password ? colors[s] : '#6F6359' }}>{password ? words[s] : c('pw.hint')}</span>
    </div>
  )
}
