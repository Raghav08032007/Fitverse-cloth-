import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ImageUp, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { DepthButton } from '../../components/buttons/DepthButton'
import { HoldButton } from '../../components/buttons/HoldButton'
import { Field } from '../../components/Field'
import { RingsLoader } from '../../components/RingsLoader'
import { useToast } from '../../components/Toast'
import { ApiError, CATEGORIES, GARMENT_FIELDS, store, type GarmentSize, type ProductInput } from '../../lib/api'
import { cn } from '../../lib/cn'

// Which garment measurements matter for each category (the rest stay hidden).
const FIELDS_FOR: Record<string, (keyof GarmentSize)[]> = {
  kurta: ['chest', 'waist', 'hip', 'shoulder', 'sleeve', 'length'], shirt: ['chest', 'waist', 'shoulder', 'sleeve', 'length'],
  tshirt: ['chest', 'waist', 'shoulder', 'length'], kurti: ['chest', 'waist', 'hip', 'shoulder', 'length'],
  blouse: ['chest', 'waist', 'shoulder', 'length'], dress: ['chest', 'waist', 'hip', 'shoulder', 'length'],
  trousers: ['waist', 'hip', 'inseam', 'length'], jeans: ['waist', 'hip', 'inseam', 'length'],
}
const DEFAULT_SIZES = ['S', 'M', 'L', 'XL'].map((label) => ({ label }))
const EMPTY: ProductInput = { sku: '', name: '', category: 'kurta', fitStyle: 'regular', priceInr: null, active: true, sizes: DEFAULT_SIZES }

export default function ProductEditor() {
  const { id } = useParams()
  const isNew = !id
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const existing = useQuery({ queryKey: ['brand-product', id], queryFn: () => store.product(Number(id)), enabled: !isNew })
  const [form, setForm] = useState<ProductInput>(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)

  useEffect(() => {
    const p = existing.data?.product
    if (p) setForm({ sku: p.sku, name: p.name, category: p.category, fitStyle: p.fitStyle, priceInr: p.priceInr, active: p.active, sizes: p.sizes })
  }, [existing.data])

  const save = useMutation({
    mutationFn: async () => {
      const body = { ...form, sizes: form.sizes.filter((s) => s.label.trim()) }
      const r = isNew ? await store.createProduct(body) : await store.updateProduct(Number(id), body)
      if (photo) {
        setPhotoBusy(true)
        try { return await store.productPhoto(r.product.id, photo) } finally { setPhotoBusy(false) }
      }
      return r
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['brand-products'] })
      toast(isNew ? 'Product added' : 'Product saved')
      nav(`/brand/products/${r.product.id}`, { replace: true })
      setPhoto(null)
      existing.refetch()
    },
    onError: (e) => { if (e instanceof ApiError) setErrors({ ...e.fields, _form: Object.keys(e.fields).length ? '' : e.message }) },
  })
  const remove = useMutation({
    mutationFn: () => store.deleteProduct(Number(id)),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['brand-products'] }); toast('Product deleted'); nav('/brand') },
  })

  if (!isNew && existing.isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div>
  const fields = GARMENT_FIELDS.filter((f) => FIELDS_FOR[form.category]?.includes(f.key))
  const set = (patch: Partial<ProductInput>) => { setForm((f) => ({ ...f, ...patch })); setErrors({}) }
  const setSize = (i: number, key: keyof GarmentSize, v: string) =>
    set({ sizes: form.sizes.map((s, j) => (j === i ? { ...s, [key]: key === 'label' ? v.toUpperCase() : v === '' ? undefined : Number(v) } : s)) })
  const current = existing.data?.product

  return (
    <section className="min-h-[100svh] pb-24 pt-[104px]">
      <div className="wrap max-w-5xl">
        <Link to="/brand" className="inline-flex min-h-11 items-center text-sm font-bold text-muted hover:text-ink">← Brand Hub</Link>
        <h1 className="text-[clamp(2.2rem,4.6vw,3.6rem)] leading-[1.03]">{isNew ? 'Add a product' : form.name || 'Product'}</h1>

        <form onSubmit={(e) => { e.preventDefault(); save.mutate() }} noValidate className="mt-8 grid gap-8 lg:grid-cols-[300px_1fr]" aria-label="Product">
          <div>
            <label className="group relative grid aspect-[4/5] cursor-pointer place-items-center overflow-hidden rounded-[28px] border-2 border-dashed border-sand bg-ivory transition-colors hover:border-ink/40">
              {photo ? <img src={URL.createObjectURL(photo)} alt="New product photo" className="absolute inset-0 size-full object-contain p-4" />
                : current?.image ? <img src={current.image} alt={current.name} className="absolute inset-0 size-full object-contain p-4" />
                : <span className="grid place-items-center gap-2 p-6 text-center text-muted"><ImageUp className="size-9 transition-transform group-hover:-translate-y-1" aria-hidden /><span className="font-bold text-ink">Shop Scan</span><span className="text-sm">Photograph the garment on a hanger or laid flat. We remove the background.</span></span>}
              <input type="file" accept="image/*" className="sr-only" data-testid="product-photo" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            </label>
            {photoBusy && <p className="mt-3 flex items-center gap-2 text-sm font-bold text-kumkum"><RingsLoader label="Cutting out" /> Removing the background…</p>}
            {current && (
              <div className="mt-4 grid gap-2 text-sm">
                <Link to={current.path} className="font-bold underline decoration-marigold decoration-2 underline-offset-4">Open the product page</Link>
                <Link to={`/brand/tags?ids=${current.id}`} className="font-bold underline decoration-marigold decoration-2 underline-offset-4">Print its QR Trial Tag</Link>
              </div>
            )}
          </div>

          <div className="grid gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Product name" name="name" value={form.name} error={errors.name} onChange={(e) => set({ name: e.target.value })} />
              <Field label="SKU" name="sku" value={form.sku} error={errors.sku} onChange={(e) => set({ sku: e.target.value })} />
              <label className="grid gap-1.5 text-sm font-bold">Category
                <select value={form.category} onChange={(e) => set({ category: e.target.value })} className="min-h-14 rounded-2xl border-2 border-sand bg-paper px-4 text-base font-semibold">
                  {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm font-bold">Cut
                <select value={form.fitStyle} onChange={(e) => set({ fitStyle: e.target.value })} className="min-h-14 rounded-2xl border-2 border-sand bg-paper px-4 text-base font-semibold">
                  <option value="slim">Slim</option><option value="regular">Regular</option><option value="relaxed">Relaxed</option>
                </select>
              </label>
              <Field label="Price (₹, optional)" name="price" inputMode="numeric" value={form.priceInr?.toString() ?? ''} error={errors.priceInr}
                onChange={(e) => set({ priceInr: e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null })} />
              <label className="flex min-h-14 items-center gap-3 rounded-2xl border-2 border-sand px-4 font-semibold">
                <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} className="size-5 accent-[#2E9E6B]" /> Visible to shoppers
              </label>
            </div>

            <div>
              <h2 className="text-2xl">Size chart</h2>
              <p className="mt-1 text-sm text-muted">Measure the garment itself, in cm. Chest, waist and hips are the full way round (laid flat × 2).</p>
              {errors.sizes && <p className="mt-2 text-sm font-semibold text-kumkum-deep">{errors.sizes}</p>}
              <div className="mt-4 overflow-x-auto rounded-2xl bg-ivory p-3">
                <table className="w-full text-sm" aria-label="Size chart">
                  <thead><tr className="text-left text-muted"><th className="px-2 py-2">Size</th>{fields.map((f) => <th key={f.key} className="px-2 py-2">{f.label}</th>)}<th /></tr></thead>
                  <tbody>
                    {form.sizes.map((s, i) => (
                      <tr key={i}>
                        <td className="px-1 py-1"><input aria-label={`Size ${i + 1} label`} value={s.label} onChange={(e) => setSize(i, 'label', e.target.value)} className="h-11 w-16 rounded-xl border-2 border-sand bg-paper px-2 font-bold" /></td>
                        {fields.map((f) => (
                          <td key={f.key} className="px-1 py-1">
                            <input aria-label={`${s.label || `Size ${i + 1}`} ${f.label}`} inputMode="decimal" value={s[f.key]?.toString() ?? ''} onChange={(e) => setSize(i, f.key, e.target.value.replace(/[^\d.]/g, ''))}
                              className="h-11 w-20 rounded-xl border-2 border-sand bg-paper px-2 tabular-nums" />
                          </td>
                        ))}
                        <td><button type="button" aria-label={`Remove size ${s.label}`} onClick={() => set({ sizes: form.sizes.filter((_, j) => j !== i) })} className="grid size-10 place-items-center rounded-xl text-muted hover:bg-kumkum/10 hover:text-kumkum"><X className="size-4" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button type="button" onClick={() => set({ sizes: [...form.sizes, { label: '' }] })} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-bold hover:bg-paper"><Plus className="size-4" aria-hidden /> Add a size</button>
              </div>
            </div>
            {errors._form && <p role="alert" className="rounded-2xl bg-kumkum/10 p-4 text-sm font-semibold text-kumkum-deep">{errors._form}</p>}
            <div className="flex flex-wrap items-center gap-4">
              <DepthButton type="submit" busy={save.isPending} className="sm:w-64">{isNew ? 'Add product' : 'Save product'}</DepthButton>
            </div>
            {!isNew && (
              <div className={cn('mt-6 rounded-[24px] border-2 border-kumkum/25 bg-kumkum/5 p-5')}>
                <p className="flex items-center gap-2 font-bold text-kumkum-deep"><Trash2 className="size-4" aria-hidden /> Delete this product</p>
                <p className="mt-1 text-sm text-muted">Its QR tags stop working and its Fit Verified codes are removed.</p>
                <div className="mt-3 max-w-xs"><HoldButton onConfirm={() => remove.mutate()} busy={remove.isPending}>Hold to delete product</HoldButton></div>
              </div>
            )}
          </div>
        </form>
      </div>
    </section>
  )
}
