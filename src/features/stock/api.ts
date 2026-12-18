import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { ConflictError } from '@/features/catalogue/api'

export interface StockCheck {
  id: string
  status: 'draft' | 'completed'
  check_date: string
  supplier_ids: string[] | null
  completed_at: string | null
  created_at: string
  version: number
  completed_by_profile: { full_name: string | null; email: string | null } | null
}

export interface StockItem {
  id: string
  qty: number | null
  version: number
  product: { id: string; name: string; unit: string; supplier_id: string; category_id: string | null }
}

/** Stock checks of the cafe for one date, newest first. */
export function useStockChecksOn(cafeId: string, date: string) {
  return useQuery({
    queryKey: ['stockChecks', cafeId, date],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('stock_checks')
        .select('id, status, check_date, supplier_ids, completed_at, created_at, version, completed_by_profile:profiles!stock_checks_completed_by_fkey(full_name, email)')
        .eq('cafe_id', cafeId)
        .eq('check_date', date)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as unknown as StockCheck[]
    },
  })
}

export function useStockItems(checkId: string | undefined) {
  return useQuery({
    enabled: !!checkId,
    queryKey: ['stockItems', checkId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('stock_check_items')
        .select('id, qty, version, product:products!inner(id, name, unit, supplier_id, category_id)')
        .eq('stock_check_id', checkId!)
      if (error) throw error
      return ((data ?? []) as unknown as StockItem[])
        .map((i) => ({ ...i, qty: i.qty === null ? null : Number(i.qty) }))
        .sort((a, b) => a.product.name.localeCompare(b.product.name))
    },
  })
}

export function useStartStockCheck(cafeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (supplierIds: string[] | null) => {
      const { data, error } = await supabase.rpc('start_stock_check', { p_cafe_id: cafeId, p_supplier_ids: supplierIds })
      if (error) throw error
      return data as { id: string }
    },
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ['stockChecks', cafeId] })
      void qc.invalidateQueries({ queryKey: ['stockItems', c.id] })
    },
  })
}

export function useSaveStockItem(checkId: string, userId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { id: string; version: number; qty: number | null }) => {
      const { data, error } = await supabase
        .from('stock_check_items')
        .update({ qty: v.qty, updated_by: userId })
        .eq('id', v.id)
        .eq('version', v.version)
        .select('id, qty, version')
      if (error) throw error
      if (!data?.length) throw new ConflictError()
      return data[0] as { id: string; qty: number | null; version: number }
    },
    onSuccess: (row) => {
      // Update the cached line in place so typing stays smooth (no refetch).
      qc.setQueryData<StockItem[]>(['stockItems', checkId], (old) =>
        old?.map((i) => (i.id === row.id ? { ...i, qty: row.qty === null ? null : Number(row.qty), version: row.version } : i)))
    },
    onError: (e) => {
      if (e instanceof ConflictError) void qc.invalidateQueries({ queryKey: ['stockItems', checkId] })
    },
  })
}

export function useCompleteStockCheck(cafeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { id: string; version: number }) => {
      const { error } = await supabase.rpc('complete_stock_check', { p_check_id: v.id, p_expected_version: v.version })
      if (error) throw error
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['stockChecks', cafeId] })
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}
