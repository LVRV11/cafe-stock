import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { ConflictError } from '@/features/catalogue/api'
import type { OrderLineForText } from './orderText'

export interface OrderRow {
  id: string
  number: string
  status: 'draft' | 'confirmed' | 'sent' | 'partially_received' | 'received' | 'cancelled'
  version: number
  supplier_id: string
  supplier_name: string
  order_date: string
  expected_delivery_date: string
  cancel_reason: string | null
  confirmed_at: string | null
  lines: (OrderLineForText & { product_id: string; recommended: number; reason: string | null; price: number | null })[]
}

export const ORDER_SELECT =
  'id, number, status, version, supplier_id, order_date, expected_delivery_date, cancel_reason, confirmed_at, supplier_snapshot, suppliers(name), ' +
  'order_items(product_id, recommended_qty, final_qty, adjust_reason, product_name, unit, pack_size, price_per_pack, products(name, unit, pack_size, price_per_pack))'

type RawItem = {
  product_id: string; recommended_qty: number; final_qty: number; adjust_reason: string | null
  product_name: string | null; unit: string | null; pack_size: number | null; price_per_pack: number | null
  products: { name: string; unit: string; pack_size: number; price_per_pack: number | null } | null
}

/** Confirmed orders use their frozen snapshot; drafts use the current catalogue. */
export function mapOrder(o: Record<string, unknown>): OrderRow {
  const items = (o.order_items as RawItem[]) ?? []
  const snap = o.supplier_snapshot as { name?: string } | null
  return {
    id: o.id as string,
    number: o.number as string,
    status: o.status as OrderRow['status'],
    version: o.version as number,
    supplier_id: o.supplier_id as string,
    supplier_name: snap?.name ?? (o.suppliers as { name: string } | null)?.name ?? '—',
    order_date: o.order_date as string,
    expected_delivery_date: o.expected_delivery_date as string,
    cancel_reason: o.cancel_reason as string | null,
    confirmed_at: o.confirmed_at as string | null,
    lines: items.map((i) => ({
      product_id: i.product_id,
      name: i.product_name ?? i.products?.name ?? '—',
      unit: i.unit ?? i.products?.unit ?? 'pcs',
      packSize: Number(i.pack_size ?? i.products?.pack_size ?? 1),
      price: i.price_per_pack ?? i.products?.price_per_pack ?? null,
      qty: Number(i.final_qty),
      recommended: Number(i.recommended_qty),
      reason: i.adjust_reason,
    })).sort((a, b) => a.name.localeCompare(b.name)),
  }
}

export function useOrders(cafeId: string, view: 'upcoming' | 'history', today: string) {
  return useQuery({
    queryKey: ['orders', cafeId, view, today],
    queryFn: async () => {
      let q = supabase.from('orders').select(ORDER_SELECT).eq('cafe_id', cafeId)
      q = view === 'upcoming'
        ? q.gte('expected_delivery_date', today).neq('status', 'cancelled').order('expected_delivery_date').order('number')
        : q.or(`expected_delivery_date.lt.${today},status.eq.cancelled`).order('expected_delivery_date', { ascending: false }).limit(200)
      const { data, error } = await q
      if (error) throw error
      return (data ?? []).map((o) => mapOrder(o as unknown as Record<string, unknown>))
    },
  })
}

export function useOrderActions(cafeId: string) {
  const qc = useQueryClient()
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['orders', cafeId] })
    void qc.invalidateQueries({ queryKey: ['calculation', cafeId] })
    void qc.invalidateQueries({ queryKey: ['dashboard'] })
  }
  const confirm = useMutation({
    mutationFn: async (o: { id: string; version: number }) => {
      const { error } = await supabase.rpc('confirm_order', { p_order_id: o.id, p_expected_version: o.version })
      if (error) throw error
    },
    onSettled: done,
  })
  const cancel = useMutation({
    mutationFn: async (o: { id: string; version: number; reason: string }) => {
      const { error } = await supabase.rpc('set_order_status', {
        p_order_id: o.id, p_status: 'cancelled', p_expected_version: o.version, p_reason: o.reason,
      })
      if (error) throw error
    },
    onSettled: done,
  })
  const moveDate = useMutation({
    mutationFn: async (o: { id: string; version: number; date: string }) => {
      const { data, error } = await supabase
        .from('orders')
        .update({ expected_delivery_date: o.date })
        .eq('id', o.id)
        .eq('version', o.version)
        .select('id')
      if (error) throw error
      if (!data?.length) throw new ConflictError()
    },
    onSettled: done,
  })
  return { confirm, cancel, moveDate }
}
