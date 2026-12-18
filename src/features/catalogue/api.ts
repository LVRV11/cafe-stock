import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { Category, Product, ScheduleSlotRow, Supplier } from './types'

const SUPPLIER_COLUMNS =
  'id, cafe_id, name, contact_name, phone, email, notes, default_cutoff_time, min_order_amount, is_active, is_demo, version, supplier_order_schedules(id, order_weekday, lead_days, cutoff_time, we_order)'

/** Thrown when an optimistic-lock update matched no row: someone else saved first. */
export class ConflictError extends Error {
  code = '40001'
  constructor() {
    super('version_conflict')
  }
}

export function useSuppliers(cafeId: string) {
  return useQuery({
    queryKey: ['suppliers', cafeId],
    queryFn: async () => {
      const { data, error } = await supabase.from('suppliers').select(SUPPLIER_COLUMNS).eq('cafe_id', cafeId).order('name')
      if (error) throw error
      return (data ?? []) as unknown as Supplier[]
    },
  })
}

export function useSupplier(id: string | undefined) {
  return useQuery({
    enabled: !!id,
    queryKey: ['supplier', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('suppliers').select(SUPPLIER_COLUMNS).eq('id', id!).single()
      if (error) throw error
      return data as unknown as Supplier
    },
  })
}

export type SupplierInput = Pick<
  Supplier,
  'name' | 'contact_name' | 'phone' | 'email' | 'notes' | 'default_cutoff_time' | 'min_order_amount' | 'is_active'
>

export function useSaveSupplier(cafeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (args: { id?: string; version?: number; values: SupplierInput; slots: ScheduleSlotRow[] }) => {
      let id = args.id
      if (id) {
        const { data, error } = await supabase
          .from('suppliers')
          .update(args.values)
          .eq('id', id)
          .eq('version', args.version!)
          .select('id')
        if (error) throw error
        if (!data?.length) throw new ConflictError()
      } else {
        const { data, error } = await supabase
          .from('suppliers')
          .insert({ ...args.values, cafe_id: cafeId })
          .select('id')
          .single()
        if (error) throw error
        id = data.id as string
      }
      const { error: sErr } = await supabase.rpc('save_supplier_schedule', {
        p_supplier_id: id,
        p_slots: args.slots.map((s) => ({
          order_weekday: s.order_weekday,
          lead_days: s.lead_days,
          cutoff_time: s.cutoff_time || null,
          we_order: s.we_order,
        })),
      })
      if (sErr) throw sErr
      return id!
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: ['suppliers'] })
      void qc.invalidateQueries({ queryKey: ['supplier', id] })
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useCategories(cafeId: string) {
  return useQuery({
    queryKey: ['categories', cafeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('product_categories')
        .select('id, name, sort_order, is_demo')
        .eq('cafe_id', cafeId)
        .order('sort_order')
        .order('name')
      if (error) throw error
      return (data ?? []) as Category[]
    },
  })
}

export function useCategoryMutations(cafeId: string) {
  const qc = useQueryClient()
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['categories'] })
    void qc.invalidateQueries({ queryKey: ['products'] })
  }
  const create = useMutation({
    mutationFn: async (v: { name: string; sort_order: number }) => {
      const { error } = await supabase.from('product_categories').insert({ ...v, cafe_id: cafeId })
      if (error) throw error
    },
    onSuccess: done,
  })
  const update = useMutation({
    mutationFn: async (v: { id: string; name: string; sort_order: number }) => {
      const { error } = await supabase.from('product_categories').update({ name: v.name, sort_order: v.sort_order }).eq('id', v.id)
      if (error) throw error
    },
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('product_categories').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: done,
  })
  return { create, update, remove }
}

const PRODUCT_COLUMNS =
  'id, cafe_id, name, category_id, supplier_id, unit, pack_size, min_order_qty, price_per_pack, safety_stock, is_active, comment, is_demo, version'

export function useProducts(cafeId: string) {
  return useQuery({
    queryKey: ['products', cafeId],
    queryFn: async () => {
      const { data, error } = await supabase.from('products').select(PRODUCT_COLUMNS).eq('cafe_id', cafeId).order('name')
      if (error) throw error
      return (data ?? []).map((p) => ({
        ...p,
        pack_size: Number(p.pack_size),
        min_order_qty: Number(p.min_order_qty),
        safety_stock: Number(p.safety_stock),
        price_per_pack: p.price_per_pack === null ? null : Number(p.price_per_pack),
      })) as Product[]
    },
  })
}

export type ProductInput = Omit<Product, 'id' | 'cafe_id' | 'is_demo' | 'version'>

export function useSaveProduct(cafeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (args: { id?: string; version?: number; values: ProductInput }) => {
      if (args.id) {
        const { data, error } = await supabase
          .from('products')
          .update(args.values)
          .eq('id', args.id)
          .eq('version', args.version!)
          .select('id')
        if (error) throw error
        if (!data?.length) throw new ConflictError()
        return args.id
      }
      const { data, error } = await supabase.from('products').insert({ ...args.values, cafe_id: cafeId }).select('id').single()
      if (error) throw error
      return data.id as string
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['products'] })
      void qc.invalidateQueries({ queryKey: ['plan'] })
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useDemoData(cafeId: string) {
  const qc = useQueryClient()
  const refresh = () => void qc.invalidateQueries()
  const load = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('load_demo_data', { p_cafe_id: cafeId })
      if (error) throw error
    },
    onSuccess: refresh,
  })
  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('delete_demo_data', { p_cafe_id: cafeId })
      if (error) throw error
    },
    onSuccess: refresh,
  })
  return { load, remove }
}
