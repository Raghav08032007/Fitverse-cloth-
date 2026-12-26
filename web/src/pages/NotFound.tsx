import { MagneticButton } from '../components/buttons/MagneticButton'

export default function NotFound() {
  return (
    <section className="hero-glow grid min-h-[100svh] place-items-center text-center text-ivory">
      <div className="wrap">
        <p className="font-display text-[clamp(6rem,18vw,14rem)] leading-none text-marigold">404</p>
        <h1 className="mt-4 text-4xl">This page doesn't fit.</h1>
        <p className="mt-3 text-ivory/70">The link may be old, or the page has moved.</p>
        <div className="mt-10 flex justify-center"><MagneticButton to="/">Go to the home page</MagneticButton></div>
      </div>
    </section>
  )
}
