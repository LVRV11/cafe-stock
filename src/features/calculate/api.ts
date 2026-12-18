import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { buildRecommendations, toLocalDateTime, type RecProductRow, type RecSupplier } from '@domain'
import { supabase } from '@/lib/supabase'

export interface ExistingOrder {
  id: string
  number: string
  status: string
  version: number
  supplier_id: string
  expected_delivery_date: string
  order_items: { product_id: string; final_qty: number; adjust_reason: string | null }[]
}

export interface CalculationData {
  calculatedAt: Date
  today: string
  suppliers: RecSupplier[]
  orders: ExistingOrder[]
}

/**
 * Loads everything the calculation needs (under RLS, as the signed-in user)
 * and runs the shared, unit-tested domain code. Nothing is written here.
 */
export function useCalculation(cafeId: string, timezone: string, check: { id: string; completed_at: string } | undefined) {
  return useQuery({
    enabled: !!check,
    queryKey: ['calculation', cafeId, check?.id],
    // Recalculate when the page is opened again: cut-offs depend on the clock.
    staleTime: 0,
    queryFn: async (): Promise<CalculationData> => {
      const nowInstant = new Date()
      const now = toLocalDateTime(nowInstant, timezone)
      const [cafeRes, suppliersRes, itemsRes, plansRes, overridesRes, incomingRes, ordersRes] = await Promise.all([
        supabase.from('cafes').select('stock_check_timing').eq('id', cafeId).single(),
        supabase
          .from('suppliers')
          .select('id, name, default_cutoff_time, min_order_amount, supplier_order_schedules(order_weekday, cutoff_time, lead_days, we_order)')
          .eq('cafe_id', cafeId)
          .eq('is_active', true),
        supabase
          .from('stock_check_items')
          .select('qty, products!inner(id, name, unit, supplier_id, pack_size, min_order_qty, safety_stock, price_per_pack, is_active)')
          .eq('stock_check_id', check!.id),
        supabase.from('weekly_consumption_plans').select('product_id, weekday, qty').eq('cafe_id', cafeId),
        supabase.from('plan_overrides').select('product_id, date, qty').eq('cafe_id', cafeId).gte('date', now.date),
        supabase.rpc('outstanding_deliveries', { p_cafe_id: cafeId, p_as_of: check!.completed_at }),
        supabase
          .from('orders')
          .select('id, number, status, version, supplier_id, expected_delivery_date, order_items(product_id, final_qty, adjust_reason)')
          .eq('cafe_id', cafeId)
          .neq('status', 'cancelled')
          .gte('expected_delivery_date', now.date),
      ])
      for (const r of [cafeRes, suppliersRes, itemsRes, plansRes, overridesRes, incomingRes, ordersRes]) if (r.error) throw r.error

      type ProductRow = RecProductRow & { is_active: boolean }
      const stock = (itemsRes.data ?? [])
        .map((it) => ({ product: it.products as unknown as ProductRow, qty: it.qty === null ? null : Number(it.qty) }))
        .filter((x): x is { product: ProductRow; qty: number } => x.qty !== null && x.product.is_active)
        .map((x) => ({
          qty: x.qty,
          product: {
            ...x.product,
            pack_size: Number(x.product.pack_size),
            min_order_qty: Number(x.product.min_order_qty),
            safety_stock: Number(x.product.safety_stock),
            price_per_pack: x.product.price_per_pack === null ? null : Number(x.product.price_per_pack),
          },
        }))

      const suppliers = buildRecommendations({
        now,
        stockCountedBeforeService: cafeRes.data!.stock_check_timing === 'before_service',
        suppliers: (suppliersRes.data ?? []).map((s) => ({
          ...s,
          min_order_amount: s.min_order_amount === null ? null : Number(s.min_order_amount),
          slots: s.supplier_order_schedules ?? [],
        })),
        stock,
        assumePastDeliveriesArrived: true,
        weeklyPlan: (plansRes.data ?? []).map((p) => ({ ...p, qty: Number(p.qty) })),
        overrides: (overridesRes.data ?? []).map((o) => ({ ...o, qty: Number(o.qty) })),
        incoming: (incomingRes.data ?? []) as { order_id: string; order_number: string; product_id: string; expected_delivery_date: string; outstanding_qty: number }[],
      })
      const orders = ((ordersRes.data ?? []) as unknown as ExistingOrder[]).map((o) => ({
        ...o,
        order_items: o.order_items.map((i) => ({ ...i, final_qty: Number(i.final_qty) })),
      }))
      return { calculatedAt: nowInstant, today: now.date, suppliers, orders }
    },
  })
}

export interface DraftLine {
  product_id: string
  recommended_qty: number
  final_qty: number
  adjust_reason: string | null
  calc_explanation: unknown
}

export function useSaveDraft(cafeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { supplierId: string; orderDate: string; deliveryDate: string; stockCheckId: string; lines: DraftLine[] }) => {
      const { data, error } = await supabase.rpc('upsert_draft_order', {
        p_cafe_id: cafeId,
        p_supplier_id: v.supplierId,
        p_order_date: v.orderDate,
        p_expected_delivery_date: v.deliveryDate,
        p_stock_check_id: v.stockCheckId,
        p_items: v.lines,
      })
      if (error) throw error
      return data as { id: string; number: string; version: number }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useConfirmOrder(cafeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { id: string; version: number }) => {
      const { data, error } = await supabase.rpc('confirm_order', { p_order_id: v.id, p_expected_version: v.version })
      if (error) throw error
      return data as { id: string; number: string; status: string }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['calculation', cafeId] })
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}
