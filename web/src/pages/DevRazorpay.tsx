import { useMutation } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { CreditCard, ShieldAlert, X } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { useToast } from '../components/Toast'
import { ApiError, billing, inr } from '../lib/api'

/**
 * Development only: stands in for Razorpay's hosted payment page when no Razorpay keys are set.
 * Each button sends the same signed webhook Razorpay would. The server refuses this in production.
 */
export default function DevRazorpay() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const pay = useMutation({
    mutationFn: (o: 'paid' | 'fail' | 'cancel') => billing.devPay(id, o),
    onSuccess: (r, o) => {
      toast(o === 'paid' ? (r.subscription === 'authorized' ? 'Payment set up' : `Paid ${r.invoices[0] ? inr(r.invoices[0].total) : ''}`) : o === 'fail' ? 'Payment failed (simulated)' : 'Cancelled')
      navigate('/brand?tab=billing')
    },
  })
  return (
    <section className="grid min-h-[100svh] place-items-center bg-[#0b1a33] px-4 pb-16 pt-[104px]">
      <motion.div initial={{ opacity: 0, y: 24, rotateX: 12 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} style={{ perspective: 900 }}
        className="w-full max-w-md rounded-[28px] bg-white p-8 shadow-[0_40px_80px_-30px_rgb(0_0_0/.6)]" data-testid="dev-razorpay">
        <p className="flex items-center gap-2 rounded-xl bg-marigold/25 px-3 py-2 text-sm font-bold"><ShieldAlert className="size-4" aria-hidden /> Payment simulator: development only</p>
        <h1 className="mt-5 font-display text-3xl">Set up your FitVerse plan</h1>
        <p className="mt-1 font-mono text-xs text-muted">{id}</p>
        <p className="mt-4 text-sm text-muted">On the live site this is Razorpay's secure page (card, UPI AutoPay or net banking). No money moves here.</p>
        {pay.error && <p className="mt-4 text-sm font-semibold text-kumkum-deep" role="alert">{pay.error instanceof ApiError ? pay.error.message : 'Something went wrong.'}</p>}
        <div className="mt-6 grid gap-3">
          <button onClick={() => pay.mutate('paid')} disabled={pay.isPending} data-testid="sim-pay"
            className="group relative rounded-2xl bg-[#1e4fd8] pb-[5px] text-white disabled:opacity-60">
            <span className="flex min-h-14 -translate-y-[5px] items-center justify-center gap-2 rounded-2xl bg-[#3972ff] font-bold transition-transform group-hover:-translate-y-[7px] group-active:translate-y-0">
              <CreditCard className="size-5" aria-hidden /> Pay successfully
            </span>
          </button>
          <button onClick={() => pay.mutate('fail')} disabled={pay.isPending} data-testid="sim-fail" className="min-h-12 rounded-2xl border-2 border-kumkum font-bold text-kumkum hover:bg-kumkum/10">Make the payment fail</button>
          <button onClick={() => pay.mutate('cancel')} disabled={pay.isPending} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl font-bold text-muted hover:bg-ink/5"><X className="size-4" aria-hidden /> Cancel the subscription</button>
        </div>
      </motion.div>
    </section>
  )
}
