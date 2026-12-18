import { useQuery } from '@tanstack/react-query'
import { addDays, normaliseTime, toLocalDateTime, weekdayOf } from '@domain'
import { supabase } from '@/lib/supabase'


export function useCatalogueCounts(cafeId: string) {
  return useQuery({
    queryKey: ['dashboard', 'counts', cafeId],
    queryFn: async () => {
      const [p, s] = await Promise.all([
        supabase.from('products').select('id', { count: 'exact', head: true }).eq('cafe_id', cafeId).eq('is_active', true),
        supabase.from('suppliers').select('id', { count: 'exact', head: true }).eq('cafe_id', cafeId).eq('is_active', true),
      ])
      if (p.error) throw p.error
      if (s.error) throw s.error
      return { products: p.count ?? 0, suppliers: s.count ?? 0 }
    },
  })
}

export interface TodayOrder {
  supplierId: string
  supplierName: string
  cutoffTime: string
  deliveryDate: string
  cutoffPassed: boolean
  existingOrder: { number: string; status: string } | null
}

/** Suppliers that take orders today, by their individual schedule. */
export function useOrdersDueToday(cafeId: string, timezone: string) {
  return useQuery({
    queryKey: ['dashboard', 'ordersToday', cafeId],
    queryFn: async (): Promise<TodayOrder[]> => {
      const now = toLocalDateTime(new Date(), timezone)
      const weekday = weekdayOf(now.date)
      const { data, error } = await supabase
        .from('suppliers')
        .select('id, name, default_cutoff_time, supplier_order_schedules!inner(order_weekday, cutoff_time, lead_days)')
        .eq('cafe_id', cafeId)
        .eq('is_active', true)
        .eq('supplier_order_schedules.order_weekday', weekday)
        // Only the days we chose to order on, not every day the supplier allows.
        .eq('supplier_order_schedules.we_order', true)
      if (error) throw error

      const slots = (data ?? []).flatMap((s) =>
        s.supplier_order_schedules.map((slot) => {
          const cutoff = normaliseTime(slot.cutoff_time ?? s.default_cutoff_time)
          return {
            supplierId: s.id as string,
            supplierName: s.name as string,
            cutoffTime: cutoff,
            deliveryDate: addDays(now.date, slot.lead_days),
            cutoffPassed: normaliseTime(now.time) >= cutoff,
          }
        }),
      )
      if (slots.length === 0) return []

      const { data: orders, error: oErr } = await supabase
        .from('orders')
        .select('supplier_id, expected_delivery_date, number, status')
        .eq('cafe_id', cafeId)
        .in('supplier_id', [...new Set(slots.map((s) => s.supplierId))])
        .neq('status', 'cancelled')
        .gte('expected_delivery_date', now.date)
      if (oErr) throw oErr

      return slots
        .map((s) => {
          const o = orders?.find((x) => x.supplier_id === s.supplierId && x.expected_delivery_date === s.deliveryDate)
          return { ...s, existingOrder: o ? { number: o.number, status: o.status } : null }
        })
        .sort((a, b) => a.cutoffTime.localeCompare(b.cutoffTime))
    },
  })
}

export function useUpcomingDeliveries(cafeId: string, timezone: string) {
  return useQuery({
    queryKey: ['dashboard', 'upcoming', cafeId],
    queryFn: async () => {
      const today = toLocalDateTime(new Date(), timezone).date
      const { data, error } = await supabase
        .from('orders')
        .select('id, number, status, expected_delivery_date, awaiting_remainder, suppliers(name)')
        .eq('cafe_id', cafeId)
        .or('status.in.(confirmed,sent),and(status.eq.partially_received,awaiting_remainder.eq.true)')
        .gte('expected_delivery_date', today)
        .lte('expected_delivery_date', addDays(today, 14))
        .order('expected_delivery_date')
        .limit(8)
      if (error) throw error
      return (data ?? []).map((o) => ({
        id: o.id as string,
        number: o.number as string,
        status: o.status as string,
        expectedDate: o.expected_delivery_date as string,
        supplierName: (o.suppliers as unknown as { name: string } | null)?.name ?? '',
      }))
    },
  })
}

export function useRecentActivity(cafeId: string, enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: ['dashboard', 'activity', cafeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('activity_logs')
        .select('id, entity_type, action, created_at, actor:profiles(full_name, email)')
        .eq('cafe_id', cafeId)
        .order('created_at', { ascending: false })
        .limit(8)
      if (error) throw error
      return (data ?? []).map((a) => {
        const actor = a.actor as unknown as { full_name: string; email: string | null } | null
        return {
          id: a.id as number,
          entityType: a.entity_type as string,
          action: a.action as string,
          createdAt: a.created_at as string,
          actorName: actor ? actor.full_name || actor.email || '' : '',
        }
      })
    },
  })
}
