import { Download, Link2, MousePointerClick, Puzzle, Smartphone } from 'lucide-react'
import { Link } from 'react-router'

const STEPS = [
  { icon: Download, title: 'Download', text: 'Get the FitVerse Lens zip and unzip it anywhere.' },
  { icon: Puzzle, title: 'Add to Chrome', text: 'Open chrome://extensions, switch on Developer mode, choose "Load unpacked" and pick the fitverse-lens folder.' },
  { icon: MousePointerClick, title: 'Right-click a product', text: 'On any store, right-click the product photo (or anywhere on the product page) and choose "Try on in FitVerse". The first time, Lens asks to fetch pictures from stores.' },
]

export default function LensPage() {
  return (
    <section className="hero-glow min-h-[100svh] pb-20 pt-[104px] text-ivory">
      <div className="wrap max-w-5xl">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-marigold">FitVerse Lens</p>
        <h1 className="mt-2 text-[clamp(2.4rem,5vw,4rem)] leading-[1.02]">Try on clothes from <em className="font-light italic text-marigold">any</em> store.</h1>
        <p className="mt-4 max-w-2xl text-lg text-ivory/70">Lens brings a product photo from any shopping site into your Trial Room. Your browser fetches the photo you choose, the way the store already shows it to you, and hands it to the Trial Room. So it works on stores that block other websites too, and nothing about the page or you is sent.</p>

        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <div key={s.title} className="rounded-[28px] bg-ivory/6 p-6 ring-1 ring-ivory/10">
              <span className="font-display text-5xl text-marigold">{i + 1}</span>
              <s.icon className="mt-3 size-6 text-ivory/70" aria-hidden />
              <h2 className="mt-3 text-2xl">{s.title}</h2>
              <p className="mt-2 text-ivory/70">{s.text}</p>
            </div>
          ))}
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          <a href="/fitverse-lens.zip" download className="inline-flex min-h-14 items-center gap-2 rounded-full bg-marigold px-7 font-bold text-ink shadow-[0_10px_40px_-10px_rgb(240_168_48/.7)] transition-transform hover:-translate-y-0.5">
            <Download className="size-5" aria-hidden /> Download FitVerse Lens
          </a>
          <Link to="/trial-room" className="inline-flex min-h-14 items-center rounded-full border border-ivory/25 px-7 font-bold">Open the Trial Room</Link>
        </div>

        <div className="mt-14 grid gap-5 md:grid-cols-2">
          <div className="rounded-[28px] bg-ivory/6 p-6 ring-1 ring-ivory/10">
            <Smartphone className="size-6 text-marigold" aria-hidden />
            <h2 className="mt-3 text-2xl">On your phone</h2>
            <p className="mt-2 text-ivory/70">Phones don't run extensions. Add FitVerse to your home screen once (browser menu → <b>Install app</b>), then in any shopping app tap <b>Share → FitVerse</b> on a product photo or link. Or save the photo and upload it in the Trial Room.</p>
          </div>
          <div className="rounded-[28px] bg-ivory/6 p-6 ring-1 ring-ivory/10">
            <Link2 className="size-6 text-marigold" aria-hidden />
            <h2 className="mt-3 text-2xl">Which links work</h2>
            <p className="mt-2 text-ivory/70">With Lens: any store. Pasted links: product pages that show a preview when shared, but some stores (H&M, Zara and others) refuse other websites, so use Lens or copy the photo. Photos on a plain background give the cleanest try-on.</p>
          </div>
        </div>
      </div>
    </section>
  )
}
