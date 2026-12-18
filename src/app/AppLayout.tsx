import { LogOut, Menu } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { hasAtLeast } from '@/features/auth/roles'
import { useAccount, useAuth } from '@/features/auth/useAuth'
import { cn } from '@/lib/utils'
import { navItems } from './navigation'

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation()
  const { membership } = useAccount()
  return (
    <nav className="flex flex-col gap-1">
      {navItems
        .filter((item) => hasAtLeast(membership.role, item.minRole))
        .map(({ to, labelKey, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-white',
                isActive && 'bg-sidebar-accent text-white',
              )
            }
          >
            <Icon className="size-4" />
            {t(labelKey)}
          </NavLink>
        ))}
    </nav>
  )
}

function CafeSwitcher({ onSwitch }: { onSwitch?: () => void }) {
  const { t } = useTranslation()
  const { membership, memberships } = useAccount()
  const { switchCafe } = useAuth()
  const navigate = useNavigate()
  if (memberships.length < 2) return null
  return (
    <div className="mb-4">
      <Select
        value={membership.cafeId}
        onValueChange={(id) => {
          switchCafe(id)
          // The open page may show something that belongs to the other cafe.
          void navigate('/')
          onSwitch?.()
        }}
      >
        <SelectTrigger
          aria-label={t('nav.cafe')}
          className="w-full border-white/20 bg-sidebar-accent text-white [&_svg]:text-white/70"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {memberships.map((m) => (
            <SelectItem key={m.cafeId} value={m.cafeId}>
              {m.cafeName}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function AccountBox() {
  const { t } = useTranslation()
  const { profile, membership } = useAccount()
  const { signOut } = useAuth()
  return (
    <div className="border-t border-white/10 pt-4 text-sidebar-foreground">
      <div className="truncate text-sm font-medium">{profile.fullName || profile.email}</div>
      <div className="mb-3 text-xs text-sidebar-foreground/60">
        {t(`roles.${membership.role}`)} · {membership.cafeName}
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-white"
        onClick={() => void signOut()}
      >
        <LogOut className="size-4" /> {t('nav.signOut')}
      </Button>
    </div>
  )
}

export function AppLayout() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[240px_1fr]">
      {/* Desktop sidebar */}
      <aside className="no-print sticky top-0 hidden h-svh flex-col justify-between bg-sidebar p-4 lg:flex">
        <div>
          <div className="mb-6 px-3 text-base font-semibold tracking-wide text-white">{t('app.name')}</div>
          <CafeSwitcher />
          <NavLinks />
        </div>
        <AccountBox />
      </aside>

      {/* Mobile top bar */}
      <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between bg-sidebar px-4 lg:hidden">
        <span className="font-semibold tracking-wide text-white">{t('app.name')}</span>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="text-white hover:bg-sidebar-accent" aria-label={t('nav.menu')}>
              <Menu className="size-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 border-none bg-sidebar p-4">
            <SheetHeader className="p-0 pb-4">
              <SheetTitle className="text-white">{t('app.name')}</SheetTitle>
            </SheetHeader>
            <div className="flex h-full flex-col justify-between pb-6">
              <div>
                <CafeSwitcher onSwitch={() => setOpen(false)} />
                <NavLinks onNavigate={() => setOpen(false)} />
              </div>
              <AccountBox />
            </div>
          </SheetContent>
        </Sheet>
      </header>

      <main className="min-w-0 p-4 sm:p-6 lg:p-8">
        <Outlet />
      </main>
    </div>
  )
}
