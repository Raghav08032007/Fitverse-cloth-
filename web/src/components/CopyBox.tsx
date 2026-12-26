import { Check, Copy } from 'lucide-react'
import { useState } from 'react'

/** A dark code box with a Copy button. */
export function CopyBox({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return (
    <div className="relative min-w-0 max-w-full rounded-2xl bg-ink p-4 text-ivory">
      <pre className="overflow-x-auto pr-24 text-[13px] leading-relaxed"><code>{text}</code></pre>
      <button type="button" onClick={async () => { await navigator.clipboard?.writeText(text).catch(() => {}); setDone(true); setTimeout(() => setDone(false), 1600) }}
        className="absolute right-3 top-3 inline-flex min-h-10 items-center gap-2 rounded-xl bg-ivory/10 px-3 text-sm font-bold hover:bg-ivory/20" aria-label={`Copy ${label}`}>
        {done ? <><Check className="size-4 text-ideal" aria-hidden />Copied</> : <><Copy className="size-4" aria-hidden />Copy</>}
      </button>
    </div>
  )
}
