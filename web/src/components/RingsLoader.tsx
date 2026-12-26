import { useCommon } from '../lib/i18n'

/** Three measuring rings that pulse in turn: the FitVerse loading state. */
export function RingsLoader({ label }: { label?: string }) {
  const c = useCommon()
  label ??= c('working')
  return (
    <span role="status" className="inline-flex items-center gap-1.5">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-2.5 w-5 rounded-[50%] border-2 border-current"
          style={{ animation: `ringpulse 0.9s ${i * 0.15}s ease-in-out infinite` }}
        />
      ))}
      <span className="sr-only">{label}</span>
      <style>{'@keyframes ringpulse{0%,100%{transform:scaleX(.7);opacity:.45}50%{transform:scaleX(1.05);opacity:1}}'}</style>
    </span>
  )
}
