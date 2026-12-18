import { zodResolver } from '@hookform/resolvers/zod'
import { normaliseTime, type Weekday } from '@domain'
import { Plus, Trash2 } from 'lucide-react'
import { useEffect } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { Field } from '@/components/common/Field'
import { NativeSelect } from '@/components/common/NativeSelect'
import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useSaveSupplier, useSupplier } from '@/features/catalogue/api'
import { deliveryWeekdayOf, leadDaysFor, WEEKDAYS } from '@/features/catalogue/types'
import { useAccount } from '@/features/auth/useAuth'
import { cn } from '@/lib/utils'
import { errorMessage } from '@/lib/errors'

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/

export function SupplierFormPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const isNew = !id || id === 'new'
  const { membership } = useAccount()
  const navigate = useNavigate()
  const supplier = useSupplier(isNew ? undefined : id)
  const save = useSaveSupplier(membership.cafeId)

  const schema = z.object({
    name: z.string().trim().min(1, t('validation.required')),
    contact_name: z.string().trim(),
    phone: z.string().trim(),
    email: z.union([z.literal(''), z.string().trim().email(t('validation.email'))]),
    notes: z.string(),
    default_cutoff_time: z.string().regex(timeRe, t('validation.time')),
    min_order_amount: z.string().refine((v) => v === '' || Number(v) >= 0, t('validation.nonNegative')),
    is_active: z.boolean(),
    slots: z
      .array(
        z.object({
          order_weekday: z.coerce.number<string>().int().min(1).max(7),
          delivery_weekday: z.coerce.number<string>().int().min(1).max(7),
          cutoff_time: z.string().refine((v) => v === '' || timeRe.test(v), t('validation.time')),
          we_order: z.boolean(),
        }),
      )
      .superRefine((slots, ctx) => {
        const seen = new Set<string>()
        slots.forEach((s, i) => {
          const key = `${s.order_weekday}-${s.delivery_weekday}`
          if (seen.has(key)) ctx.addIssue({ code: 'custom', message: t('suppliers.duplicateSlot'), path: [i, 'order_weekday'] })
          seen.add(key)
        })
      }),
  })
  type FormIn = z.input<typeof schema>
  type FormOut = z.output<typeof schema>

  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '', contact_name: '', phone: '', email: '', notes: '', default_cutoff_time: '14:00',
      min_order_amount: '', is_active: true, slots: [],
    },
  })
  const { register, control, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting, isDirty } } = form
  const slots = useFieldArray({ control, name: 'slots' })

  useEffect(() => {
    const s = supplier.data
    if (!s) return
    reset({
      name: s.name,
      contact_name: s.contact_name ?? '',
      phone: s.phone ?? '',
      email: s.email ?? '',
      notes: s.notes ?? '',
      default_cutoff_time: normaliseTime(s.default_cutoff_time),
      min_order_amount: s.min_order_amount === null ? '' : String(s.min_order_amount),
      is_active: s.is_active,
      slots: [...s.supplier_order_schedules]
        .sort((a, b) => a.order_weekday - b.order_weekday)
        .map((x) => ({
          order_weekday: String(x.order_weekday),
          delivery_weekday: String(deliveryWeekdayOf(x)),
          cutoff_time: x.cutoff_time ? normaliseTime(x.cutoff_time) : '',
          we_order: x.we_order,
        })),
    })
  }, [supplier.data, reset])

  const onSubmit = async (v: FormOut) => {
    try {
      const savedId = await save.mutateAsync({
        id: isNew ? undefined : id,
        version: supplier.data?.version,
        values: {
          name: v.name,
          contact_name: v.contact_name || null,
          phone: v.phone || null,
          email: v.email || null,
          notes: v.notes || null,
          default_cutoff_time: v.default_cutoff_time,
          min_order_amount: v.min_order_amount === '' ? null : Number(v.min_order_amount),
          is_active: v.is_active,
        },
        slots: v.slots.map((s) => ({
          order_weekday: s.order_weekday as Weekday,
          lead_days: leadDaysFor(s.order_weekday as Weekday, s.delivery_weekday as Weekday),
          cutoff_time: s.cutoff_time || null,
          we_order: s.we_order,
        })),
      })
      toast.success(t('common.saved'))
      if (isNew) navigate(`/suppliers/${savedId}`, { replace: true })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  if (!isNew && supplier.isError) return <p className="text-sm text-destructive">{errorMessage(supplier.error)}</p>
  // Don't show an empty, editable form while the supplier is still loading.
  if (!isNew && supplier.isPending) return <p className="text-sm text-muted-foreground">{t('common.loading')}</p>

  return (
    <form className="mx-auto max-w-3xl space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
      <PageHeader
        title={isNew ? t('suppliers.new') : (supplier.data?.name ?? t('common.loading'))}
        actions={
          <>
            <Button type="button" variant="outline" onClick={() => navigate('/suppliers')}>{t('common.back')}</Button>
            <Button type="submit" disabled={isSubmitting || (!isNew && !isDirty)}>
              {isSubmitting ? t('common.saving') : t('common.save')}
            </Button>
          </>
        }
      />

      <Card>
        <CardHeader><CardTitle className="text-base">{t('suppliers.details')}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t('suppliers.name')} htmlFor="name" error={errors.name?.message}>
              <Input id="name" {...register('name')} aria-invalid={!!errors.name} />
            </Field>
          </div>
          <Field label={t('suppliers.contactName')} htmlFor="contact_name"><Input id="contact_name" {...register('contact_name')} /></Field>
          <Field label={t('suppliers.phone')} htmlFor="phone"><Input id="phone" type="tel" {...register('phone')} /></Field>
          <Field label={t('suppliers.email')} htmlFor="email" error={errors.email?.message}>
            <Input id="email" type="email" {...register('email')} aria-invalid={!!errors.email} />
          </Field>
          <Field label={t('suppliers.minOrderAmount')} htmlFor="min" error={errors.min_order_amount?.message} hint={t('suppliers.minOrderAmountHint')}>
            <Input id="min" type="number" inputMode="decimal" min={0} step="0.01" {...register('min_order_amount')} />
          </Field>
          <div className="sm:col-span-2">
            <Field label={t('suppliers.notes')} htmlFor="notes"><Textarea id="notes" rows={2} {...register('notes')} /></Field>
          </div>
          <label className="flex items-center gap-3 text-sm sm:col-span-2">
            <Switch checked={watch('is_active')} onCheckedChange={(v) => setValue('is_active', v, { shouldDirty: true })} />
            {t('common.active')}
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('suppliers.schedule')}</CardTitle>
          <p className="text-sm text-muted-foreground">{t('suppliers.scheduleHelp')}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-48">
            <Field label={t('suppliers.defaultCutoff')} htmlFor="cutoff" error={errors.default_cutoff_time?.message}>
              <Input id="cutoff" type="time" {...register('default_cutoff_time')} />
            </Field>
          </div>
          {slots.fields.length === 0 && <p className="text-sm text-muted-foreground">{t('suppliers.noSchedule')}</p>}
          {slots.fields.map((f, i) => {
            const o = Number(watch(`slots.${i}.order_weekday`))
            const d = Number(watch(`slots.${i}.delivery_weekday`))
            const nextWeek = o === d
            const weOrder = watch(`slots.${i}.we_order`)
            return (
              <div key={f.id} className={cn(
                'grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-md border p-3 sm:grid-cols-[1fr_1fr_8rem_auto]',
                weOrder && 'border-red-600/60 bg-red-50',
              )}>
                <Field label={t('suppliers.orderDay')} error={errors.slots?.[i]?.order_weekday?.message}>
                  <NativeSelect {...register(`slots.${i}.order_weekday`)}>
                    {WEEKDAYS.map((w) => <option key={w} value={w}>{t(`weekdays.${w}`)}</option>)}
                  </NativeSelect>
                </Field>
                <Field label={t('suppliers.deliveryDay')} hint={nextWeek ? t('suppliers.nextWeekHint') : undefined}>
                  <NativeSelect {...register(`slots.${i}.delivery_weekday`)}>
                    {WEEKDAYS.map((w) => <option key={w} value={w}>{t(`weekdays.${w}`)}</option>)}
                  </NativeSelect>
                </Field>
                <div className="col-span-2 sm:col-span-1">
                  <Field label={t('suppliers.slotCutoff')} error={errors.slots?.[i]?.cutoff_time?.message}>
                    <Input type="time" {...register(`slots.${i}.cutoff_time`)} />
                  </Field>
                </div>
                <Button type="button" variant="ghost" size="icon" aria-label={t('common.remove')} onClick={() => slots.remove(i)}
                  className="row-start-1 col-start-3 sm:col-start-4">
                  <Trash2 className="size-4" />
                </Button>
                <label className={cn('col-span-full flex items-center gap-3 text-sm', weOrder && 'font-bold text-red-700')}>
                  <Switch
                    checked={weOrder}
                    onCheckedChange={(v) => setValue(`slots.${i}.we_order`, v, { shouldDirty: true })}
                  />
                  {t('suppliers.weOrder')}
                </label>
              </div>
            )
          })}
          <Button type="button" variant="outline" size="sm"
            onClick={() => slots.append({ order_weekday: '1', delivery_weekday: '2', cutoff_time: '', we_order: true })}>
            <Plus className="size-4" /> {t('suppliers.addSlot')}
          </Button>
        </CardContent>
      </Card>
    </form>
  )
}
