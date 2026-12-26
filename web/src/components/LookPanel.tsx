import { motion } from 'motion/react'
import { Eye, Palette, Save, Sparkles, Wand2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import type { LookSuggestion, StyleProfile } from '../lib/api'
import { cn } from '../lib/cn'
import {
  BINDI_SHADES, BLUSH_SHADES, HAIR_SHADES, LIP_SHADES, NO_MAKEUP, SHADOW_SHADES,
  type HairSettings, type MakeupSettings, type Swatch,
} from '../lib/makeup'

/** A glossy colour orb: the shade, lit from the top left, that lifts on hover. */
export function Orb({ hex, on, label, onClick, size = 'md', kind = 'orb' }: {
  hex: string; on: boolean; label: string; onClick: () => void; size?: 'sm' | 'md'; kind?: 'orb' | 'lipstick' | 'strand'
}) {
  const s = size === 'sm' ? 'size-8' : 'size-10'
  return (
    <motion.button type="button" onClick={onClick} aria-pressed={on} aria-label={label} title={label}
      whileHover={{ y: -3, scale: 1.08 }} whileTap={{ scale: 0.92 }} transition={{ type: 'spring', stiffness: 500, damping: 22 }}
      className={cn('relative grid shrink-0 place-items-center rounded-full ring-2 ring-offset-2 ring-offset-ink transition-shadow', s, on ? 'ring-marigold' : 'ring-transparent')}>
      {kind === 'lipstick' ? (
        <svg viewBox="0 0 24 40" className="h-full" aria-hidden>
          <path d="M7 14 L7 6 Q7 3 12 1 Q17 3 17 6 L17 14 Z" fill={hex} />
          <path d="M7 14 L7 6 Q7 3 12 1 L11 14 Z" fill="#fff" opacity=".25" />
          <rect x="5" y="14" width="14" height="6" rx="1" fill="#d8b46a" />
          <rect x="4" y="20" width="16" height="19" rx="2" fill="#1d1a22" />
          <rect x="6" y="21" width="3" height="17" rx="1.5" fill="#fff" opacity=".12" />
        </svg>
      ) : kind === 'strand' ? (
        <span className="size-full rounded-full" style={{ background: `repeating-linear-gradient(100deg, ${hex} 0 3px, color-mix(in srgb, ${hex} 70%, white) 3px 4px, ${hex} 4px 7px), ${hex}`, boxShadow: 'inset -3px -4px 8px rgb(0 0 0/.45), inset 2px 3px 6px rgb(255 255 255/.25)' }} />
      ) : (
        <span className="size-full rounded-full" style={{ background: `radial-gradient(circle at 32% 28%, color-mix(in srgb, ${hex} 55%, white) 0%, ${hex} 42%, color-mix(in srgb, ${hex} 70%, black) 100%)`, boxShadow: '0 6px 14px -6px rgb(0 0 0/.6)' }} />
      )}
    </motion.button>
  )
}

function Row({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="mt-4">
      <p className="flex items-baseline justify-between text-xs font-bold uppercase tracking-[0.14em] text-ivory/50">{title}{hint && <span className="normal-case tracking-normal text-ivory/40">{hint}</span>}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2.5">{children}</div>
    </div>
  )
}

function Pill<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full bg-ivory/10 p-1">
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={cn('relative min-h-9 rounded-full px-3 text-xs font-bold', value === v ? 'text-ink' : 'text-ivory/70 hover:text-ivory')}>
          {value === v && <motion.span layoutId={`pill-${label}`} className="absolute inset-0 rounded-full bg-ivory" transition={{ type: 'spring', stiffness: 450, damping: 32 }} />}
          <span className="relative">{l}</span>
        </button>
      ))}
    </div>
  )
}

const same = (a?: Swatch | null, b?: Swatch | null) => !!a && !!b && a.hex === b.hex

/** Phase 6: Hair Colour and Makeup Mirror controls in the Trial Room. */
export function LookPanel({ hair, setHair, makeup, setMakeup, profile, suggestion, onBefore, onSave, canSave, saving }: {
  hair: HairSettings | null; setHair: (h: HairSettings | null) => void
  makeup: MakeupSettings; setMakeup: (m: MakeupSettings) => void
  profile: StyleProfile | null; suggestion: LookSuggestion | null
  onBefore: (on: boolean) => void; onSave: () => void; canSave: boolean; saving: boolean
}) {
  const [part, setPart] = useState<'makeup' | 'hair'>('makeup')
  const m = makeup
  const set = (patch: Partial<MakeupSettings>) => setMakeup({ ...m, ...patch })
  const toggle = (key: 'lipstick' | 'shadow' | 'blush' | 'bindi', s: Swatch) => set({ [key]: same(m[key], s) ? null : s })
  const lips = profile ? [...profile.lipsticks, ...LIP_SHADES.filter((x) => !profile.lipsticks.some((p) => p.hex === x.hex))] : LIP_SHADES
  const hairs = profile ? [...profile.hair, ...HAIR_SHADES.filter((x) => !profile.hair.some((p) => p.hex === x.hex))] : HAIR_SHADES

  function applySuggestion(s: LookSuggestion) {
    setMakeup({
      lipstick: s.makeup.lipstick, finish: s.makeup.lipstick.finish, kajal: s.makeup.kajal, liner: s.makeup.liner,
      shadow: s.makeup.shadow, blush: s.makeup.blush, bindi: s.makeup.bindi ? BINDI_SHADES[0] : null, intensity: 0.75,
    })
  }

  return (
    <div data-testid="look-panel">
      <div className="mt-3 flex items-center justify-between gap-2">
        <Pill label="Edit" value={part} onChange={setPart} options={[['makeup', 'Makeup'], ['hair', 'Hair colour']]} />
        <button type="button" data-testid="before-after"
          onPointerDown={() => onBefore(true)} onPointerUp={() => onBefore(false)} onPointerLeave={() => onBefore(false)}
          onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') onBefore(true) }} onKeyUp={() => onBefore(false)}
          className="inline-flex min-h-9 select-none items-center gap-1.5 rounded-full bg-ivory/10 px-3 text-xs font-bold hover:bg-ivory/15 active:bg-marigold active:text-ink">
          <Eye className="size-3.5" aria-hidden /> Hold for before
        </button>
      </div>

      {suggestion && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-4 rounded-2xl bg-gradient-to-br from-kumkum/25 to-marigold/15 p-3 ring-1 ring-marigold/30" data-testid="look-suggestion">
          <p className="flex items-center gap-2 text-sm font-bold"><Wand2 className="size-4 text-marigold" aria-hidden /> Suggested for {suggestion.label.toLowerCase()}</p>
          <p className="mt-1 text-xs text-ivory/70">{suggestion.makeup.lipstick.name} lips · {suggestion.makeup.eyes.toLowerCase()} · {suggestion.metal} jewellery</p>
          <button type="button" onClick={() => applySuggestion(suggestion)} className="mt-2 min-h-9 rounded-full bg-marigold px-4 text-xs font-bold text-ink">Apply this look</button>
        </motion.div>
      )}

      {part === 'makeup' ? (
        <div data-testid="makeup-controls">
          <Row title="Lipstick" hint={profile ? 'first four suit your skin' : undefined}>
            {lips.slice(0, 10).map((s) => <Orb key={s.hex} kind="lipstick" hex={s.hex} label={`${s.name} lipstick`} on={same(m.lipstick, s)} onClick={() => toggle('lipstick', s)} />)}
          </Row>
          {m.lipstick && (
            <div className="mt-3"><Pill label="Finish" value={m.finish} onChange={(v) => set({ finish: v })} options={[['matte', 'Matte'], ['satin', 'Satin'], ['gloss', 'Gloss']]} /></div>
          )}
          <Row title="Eyes">
            <button type="button" aria-pressed={m.kajal} onClick={() => set({ kajal: !m.kajal })}
              className={cn('min-h-9 rounded-full px-4 text-xs font-bold', m.kajal ? 'bg-ivory text-ink' : 'bg-ivory/10 text-ivory/75')}>Kajal</button>
            <Pill label="Eyeliner" value={m.liner} onChange={(v) => set({ liner: v })} options={[['none', 'No liner'], ['thin', 'Thin'], ['winged', 'Winged']]} />
          </Row>
          <Row title="Eyeshadow">
            {SHADOW_SHADES.map((s) => <Orb key={s.hex} size="sm" hex={s.hex} label={`${s.name} eyeshadow`} on={same(m.shadow, s)} onClick={() => toggle('shadow', s)} />)}
          </Row>
          <Row title="Blush">
            {BLUSH_SHADES.map((s) => <Orb key={s.hex} size="sm" hex={s.hex} label={`${s.name} blush`} on={same(m.blush, s)} onClick={() => toggle('blush', s)} />)}
          </Row>
          <Row title="Bindi">
            {BINDI_SHADES.map((s) => <Orb key={s.hex} size="sm" hex={s.hex} label={`${s.name} bindi`} on={same(m.bindi, s)} onClick={() => toggle('bindi', s)} />)}
          </Row>
          <label className="mt-4 grid gap-1 text-sm font-bold">
            <span className="flex justify-between"><span>Intensity</span><span className="text-ivory/55">{Math.round(m.intensity * 100)}%</span></span>
            <input type="range" min={0.2} max={1} step={0.05} value={m.intensity} onChange={(e) => set({ intensity: +e.target.value })} className="accent-marigold" aria-label="Makeup intensity" />
          </label>
          <button type="button" onClick={() => setMakeup({ ...NO_MAKEUP, intensity: m.intensity })} className="mt-2 text-xs font-bold text-ivory/60 underline underline-offset-2 hover:text-ivory">Remove all makeup</button>
        </div>
      ) : (
        <div data-testid="hair-controls">
          <Row title="Hair colour" hint={profile ? 'first four suit your undertone' : undefined}>
            {hairs.slice(0, 10).map((s) => (
              <Orb key={s.hex} kind="strand" hex={s.hex} label={`${s.name} hair`} on={hair?.hex === s.hex}
                onClick={() => setHair(hair?.hex === s.hex ? null : { shade: s.name, hex: s.hex, style: hair?.style ?? 'full', strength: hair?.strength ?? 1 })} />
            ))}
          </Row>
          {hair && (
            <>
              <div className="mt-3"><Pill label="Hair style" value={hair.style} onChange={(v) => setHair({ ...hair, style: v })} options={[['full', 'All over'], ['highlights', 'Highlights'], ['ombre', 'Ombré']]} /></div>
              <label className="mt-3 grid gap-1 text-sm font-bold">
                <span className="flex justify-between"><span>Strength</span><span className="text-ivory/55">{Math.round(hair.strength * 100)}%</span></span>
                <input type="range" min={0.2} max={1} step={0.05} value={hair.strength} onChange={(e) => setHair({ ...hair, strength: +e.target.value })} className="accent-marigold" aria-label="Hair colour strength" />
              </label>
              <button type="button" onClick={() => setHair(null)} className="mt-2 text-xs font-bold text-ivory/60 underline underline-offset-2 hover:text-ivory">Back to my own colour</button>
            </>
          )}
          <p className="mt-3 text-xs text-ivory/55">Your hair keeps its own shine and strands; only the colour changes. Dupattas and scarves are left alone. Haircuts can't be changed here.</p>
        </div>
      )}

      {!profile && (
        <Link to="/studio/style" className="mt-5 flex items-center gap-3 rounded-2xl bg-ivory/5 p-3 text-sm ring-1 ring-ivory/10 hover:bg-ivory/10">
          <Palette className="size-5 shrink-0 text-marigold" aria-hidden /><span><strong>Find colours that suit you.</strong> Your skin tone and face shape pick the shades shown first.</span>
        </Link>
      )}
      <button type="button" onClick={onSave} disabled={!canSave || saving} data-testid="save-look"
        className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-kumkum to-marigold font-bold text-ink shadow-lg transition-transform hover:-translate-y-0.5 active:scale-95 disabled:opacity-50">
        {saving ? <Sparkles className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} {canSave ? 'Save this complete look' : 'Sign in to save looks'}
      </button>
      <p className="mt-2 text-xs text-ivory/55">Makeup and hair colour are drawn on this device. A saved look keeps the photo you see, in your account; delete it any time.</p>
    </div>
  )
}
