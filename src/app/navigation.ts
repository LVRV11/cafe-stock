import { LayoutDashboard, type LucideIcon } from 'lucide-react'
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
// Each phase adds its entries here (Products, Suppliers, Weekly Plan,
// Stock Check, Calculate Orders, Orders, History, Users).
export const navItems: NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard, minRole: 'employee' },
]
