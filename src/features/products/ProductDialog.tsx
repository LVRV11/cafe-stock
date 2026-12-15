import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'
import { Field } from '@/components/common/Field'
import { NativeSelect } from '@/components/common/NativeSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useSaveProduct } from '@/features/catalogue/api'
import { type Category, type Product, type Supplier, UNITS, type Unit } from '@/features/catalogue/types'
import { useAccount } from '@/features/auth/useAuth'
import { errorMessage } from '@/lib/errors'

const num = (min: number, msg: string) => z.string().trim().refine((v) => v !== '' && !Number.isNaN(Number(v)) && Number(v) >= min, msg)

export function ProductDialog({ open, onOpenChange, product, suppliers, categories }: {
  open: boolean
  onOpenChange: (v: boolean) => void
  product: Product | null
  suppliers: Supplier[]
  categories: Category[]
}) {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const save = useSaveProduct(membership.cafeId)

  const schema = z.object({
    name: z.string().trim().min(1, t('validation.required')),
    category_id: z.string(),
    supplier_id: z.string().min(1, t('validation.required')),
    unit: z.enum(UNITS),
    pack_size: num(0.001, t('validation.positive')).refine((v) => Number(v) > 0, t('validation.positive')),
    min_order_qty: num(0, t('validation.nonNegative')),
    price_per_pack: z.string().trim().refine((v) => v === '' || Number(v) >= 0, t('validation.nonNegative')),
    safety_stock: num(0, t('validation.nonNegative')),
    is_active: z.boolean(),
    comment: z.string(),
  })
  type FormValues = z.infer<typeof schema>

  const { register, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  })

  useEffect(() => {
    if (!open) return
    reset(product ? {
      name: product.name,
      category_id: product.category_id ?? '',
      supplier_id: product.supplier_id,
      unit: product.unit,
      pack_size: String(product.pack_size),
      min_order_qty: String(product.min_order_qty),
      price_per_pack: product.price_per_pack === null ? '' : String(product.price_per_pack),
      safety_stock: String(product.safety_stock),
      is_active: product.is_active,
      comment: product.comment ?? '',
    } : {
      name: '', category_id: '', supplier_id: suppliers.find((s) => s.is_active)?.id ?? '', unit: 'kg',
      pack_size: '1', min_order_qty: '0', price_per_pack: '', safety_stock: '0', is_active: true, comment: '',
    })
  }, [open, product, suppliers, reset])

  const unit = watch('unit') as Unit | undefined

  const onSubmit = async (v: FormValues) => {
    try {
      await save.mutateAsync({
        id: product?.id,
        version: product?.version,
        values: {
          name: v.name,
          category_id: v.category_id || null,
          supplier_id: v.supplier_id,
          unit: v.unit,
          pack_size: Number(v.pack_size),
          min_order_qty: Number(v.min_order_qty),
          price_per_pack: v.price_per_pack === '' ? null : Number(v.price_per_pack),
          safety_stock: Number(v.safety_stock),
          is_active: v.is_active,
          comment: v.comment || null,
        },
      })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{product ? t('products.edit') : t('products.add')}</DialogTitle>
        </DialogHeader>
        <form id="product-form" className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit(onSubmit)} noValidate>
          <div className="sm:col-span-2">
            <Field label={t('products.name')} htmlFor="p-name" error={errors.name?.message}>
              <Input id="p-name" autoFocus {...register('name')} aria-invalid={!!errors.name} />
            </Field>
          </div>
          <Field label={t('products.supplier')} htmlFor="p-sup" error={errors.supplier_id?.message}>
            <NativeSelect id="p-sup" {...register('supplier_id')} aria-invalid={!!errors.supplier_id}>
              <option value="">—</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.is_active ? '' : ` (${t('common.inactive')})`}</option>)}
            </NativeSelect>
          </Field>
          <Field label={t('products.category')} htmlFor="p-cat">
            <NativeSelect id="p-cat" {...register('category_id')}>
              <option value="">{t('products.noCategory')}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label={t('products.unit')} htmlFor="p-unit">
            <NativeSelect id="p-unit" {...register('unit')}>
              {UNITS.map((u) => <option key={u} value={u}>{t(`units.${u}`)}</option>)}
            </NativeSelect>
          </Field>
          <Field label={t('products.packSize', { unit: unit ?? '' })} htmlFor="p-pack" error={errors.pack_size?.message} hint={t('products.packSizeHint')}>
            <Input id="p-pack" type="number" inputMode="decimal" min={0} step="any" {...register('pack_size')} />
          </Field>
          <Field label={t('products.minOrder', { unit: unit ?? '' })} htmlFor="p-moq" error={errors.min_order_qty?.message}>
            <Input id="p-moq" type="number" inputMode="decimal" min={0} step="any" {...register('min_order_qty')} />
          </Field>
          <Field label={t('products.price')} htmlFor="p-price" error={errors.price_per_pack?.message} hint={t('products.priceHint')}>
            <Input id="p-price" type="number" inputMode="decimal" min={0} step="0.01" {...register('price_per_pack')} />
          </Field>
          <Field label={t('products.safetyStock', { unit: unit ?? '' })} htmlFor="p-safety" error={errors.safety_stock?.message} hint={t('products.safetyStockHint')}>
            <Input id="p-safety" type="number" inputMode="decimal" min={0} step="any" {...register('safety_stock')} />
          </Field>
          <div className="sm:col-span-2">
            <Field label={t('products.comment')} htmlFor="p-comment"><Textarea id="p-comment" rows={2} {...register('comment')} /></Field>
          </div>
          <label className="flex items-center gap-3 text-sm">
            <Switch checked={watch('is_active') ?? true} onCheckedChange={(v) => setValue('is_active', v, { shouldDirty: true })} />
            {t('common.active')}
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="product-form" disabled={isSubmitting}>{isSubmitting ? t('common.saving') : t('common.save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
