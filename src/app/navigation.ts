import { Calculator, ListChecks, CalendarRange, ClipboardList, LayoutDashboard, Package, Settings, Tags, Truck, type LucideIcon } from 'lucide-react'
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
// Phase 5 adds Users.
export const navItems: NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard, minRole: 'employee' },
  { to: '/stock-check', labelKey: 'nav.stockCheck', icon: ClipboardList, minRole: 'employee', quickAction: true },
  { to: '/calculate', labelKey: 'nav.calculate', icon: Calculator, minRole: 'manager', quickAction: true },
  { to: '/orders', labelKey: 'nav.orders', icon: ListChecks, minRole: 'manager', quickAction: true },
  { to: '/products', labelKey: 'nav.products', icon: Package, minRole: 'employee' },
  { to: '/suppliers', labelKey: 'nav.suppliers', icon: Truck, minRole: 'employee' },
  { to: '/plan', labelKey: 'nav.weeklyPlan', icon: CalendarRange, minRole: 'employee', quickAction: true },
  { to: '/categories', labelKey: 'nav.categories', icon: Tags, minRole: 'admin' },
  { to: '/settings', labelKey: 'nav.settings', icon: Settings, minRole: 'admin' },
]
