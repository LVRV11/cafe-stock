import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Weekday } from '@domain'
import { supabase } from '@/lib/supabase'

export interface PlanCell {
  product_id: string
  weekday: Weekday
  qty: number
}

export interface PlanOverride {
  id: string
  product_id: string
  date: string
  qty: number
  note: string | null
  is_demo: boolean
}

export const cellKey = (productId: string, weekday: number) => `${productId}:${weekday}`

/** Weekly plan as a map "productId:weekday" -> qty. Missing cells mean 0. */
export function useWeeklyPlan(cafeId: string) {
  return useQuery({
    queryKey: ['plan', 'weekly', cafeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('weekly_consumption_plans')
        .select('product_id, weekday, qty')
        .eq('cafe_id', cafeId)
      if (error) throw error
      const map = new Map<string, number>()
      for (const r of data ?? []) map.set(cellKey(r.product_id as string, r.weekday as number), Number(r.qty))
      return map
    },
  })
}

export interface PlanSaveItem {
  product_id: string
  weekday: Weekday
  qty: number
  /** Value the user saw when they started editing; used to detect concurrent edits. */
  loaded_qty: number
}

export interface PlanSaveResult {
  saved: number
  conflicts: { product_id: string; weekday: number; current_qty: number | null }[]
}

export function useSaveWeeklyPlan(cafeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (items: PlanSaveItem[]) => {
      const { data, error } = await supabase.rpc('save_weekly_plan', { p_cafe_id: cafeId, p_items: items })
      if (error) throw error
      return data as PlanSaveResult
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['plan'] })
    },
  })
}

export function usePlanOverrides(cafeId: string, from: string, to: string) {
  return useQuery({
    queryKey: ['plan', 'overrides', cafeId, from, to],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('plan_overrides')
        .select('id, product_id, date, qty, note, is_demo')
        .eq('cafe_id', cafeId)
        .gte('date', from)
        .lte('date', to)
        .order('date')
      if (error) throw error
      return (data ?? []).map((o) => ({ ...o, qty: Number(o.qty) })) as PlanOverride[]
    },
  })
}

export function useOverrideMutations(cafeId: string) {
  const qc = useQueryClient()
  const done = () => void qc.invalidateQueries({ queryKey: ['plan', 'overrides'] })
  const upsert = useMutation({
    mutationFn: async (v: { product_id: string; date: string; qty: number; note: string | null }) => {
      const { error } = await supabase
        .from('plan_overrides')
        .upsert({ ...v, cafe_id: cafeId }, { onConflict: 'product_id,date' })
      if (error) throw error
    },
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('plan_overrides').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: done,
  })
  const copyWeek = useMutation({
    mutationFn: async (v: { fromMonday: string; toMonday: string }) => {
      const { data, error } = await supabase.rpc('copy_plan_overrides', {
        p_cafe_id: cafeId,
        p_from_monday: v.fromMonday,
        p_to_monday: v.toMonday,
      })
      if (error) throw error
      return data as number
    },
    onSuccess: done,
  })
  return { upsert, remove, copyWeek }
}
