import { CalendarRange, LayoutDashboard, Package, Settings, Tags, Truck, type LucideIcon } from 'lucide-react'
import type { Role } from '@/features/auth/roles'

export interface NavItem {
  to: string
  labelKey: string
  icon: LucideIcon
  minRole: Role
  /** Shown as a quick action on the dashboard. */
  quickAction?: boolean
}

// Only modules that already work are listed, so there are no dead links.
// Later phases add Stock Check, Calculate Orders, Orders, History, Users.
export const navItems: NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard, minRole: 'employee' },
  { to: '/products', labelKey: 'nav.products', icon: Package, minRole: 'employee', quickAction: true },
  { to: '/suppliers', labelKey: 'nav.suppliers', icon: Truck, minRole: 'employee', quickAction: true },
  { to: '/plan', labelKey: 'nav.weeklyPlan', icon: CalendarRange, minRole: 'employee', quickAction: true },
  { to: '/categories', labelKey: 'nav.categories', icon: Tags, minRole: 'admin' },
  { to: '/settings', labelKey: 'nav.settings', icon: Settings, minRole: 'admin' },
]
