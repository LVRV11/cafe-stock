import type { Weekday } from '@domain'

export const UNITS = ['pcs', 'kg', 'g', 'l', 'ml', 'box', 'pack', 'bottle'] as const
export type Unit = (typeof UNITS)[number]
export const WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 7]

export interface ScheduleSlotRow {
  id?: string
  order_weekday: Weekday
  lead_days: number
  cutoff_time: string | null
  /** True = we actually order on this day (used by the calculator). */
  we_order: boolean
}

export interface Supplier {
  id: string
  cafe_id: string
  name: string
  contact_name: string | null
  phone: string | null
  email: string | null
  notes: string | null
  default_cutoff_time: string
  min_order_amount: number | null
  is_active: boolean
  is_demo: boolean
  version: number
  supplier_order_schedules: ScheduleSlotRow[]
}

export interface Category {
  id: string
  name: string
  sort_order: number
  is_demo: boolean
}

export interface Product {
  id: string
  cafe_id: string
  name: string
  category_id: string | null
  supplier_id: string
  unit: Unit
  pack_size: number
  min_order_qty: number
  price_per_pack: number | null
  safety_stock: number
  is_active: boolean
  comment: string | null
  is_demo: boolean
  version: number
}

/** Delivery weekday of a slot (lead 7 = same weekday next week). */
export function deliveryWeekdayOf(slot: Pick<ScheduleSlotRow, 'order_weekday' | 'lead_days'>): Weekday {
  return ((((slot.order_weekday - 1 + slot.lead_days) % 7) + 7) % 7 + 1) as Weekday
}

/** Lead days from order weekday to delivery weekday: 1..7 (same weekday = next week). */
export function leadDaysFor(order: Weekday, delivery: Weekday): number {
  const d = (delivery - order + 7) % 7
  return d === 0 ? 7 : d
}
