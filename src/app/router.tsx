import { createBrowserRouter } from 'react-router'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { ProtectedRoute } from '@/features/auth/ProtectedRoute'
import { CalculatePage } from '@/features/calculate/CalculatePage'
import { OrdersPage } from '@/features/orders/OrdersPage'
import { StockCheckPage } from '@/features/stock/StockCheckPage'
import { WeeklyPlanPage } from '@/features/plan/WeeklyPlanPage'
import { CategoriesPage } from '@/features/products/CategoriesPage'
import { ProductsPage } from '@/features/products/ProductsPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { SupplierFormPage } from '@/features/suppliers/SupplierFormPage'
import { SuppliersPage } from '@/features/suppliers/SuppliersPage'
import { AppLayout } from './AppLayout'
import { NotFound } from './StatusPages'

const adminOnly = (el: React.ReactNode) => <ProtectedRoute minRole="admin">{el}</ProtectedRoute>

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'stock-check', element: <StockCheckPage /> },
      { path: 'calculate', element: <ProtectedRoute minRole="manager"><CalculatePage /></ProtectedRoute> },
      { path: 'orders', element: <ProtectedRoute minRole="manager"><OrdersPage /></ProtectedRoute> },
      { path: 'products', element: <ProductsPage /> },
      { path: 'categories', element: adminOnly(<CategoriesPage />) },
      { path: 'suppliers', element: <SuppliersPage /> },
      { path: 'suppliers/new', element: adminOnly(<SupplierFormPage />) },
      { path: 'suppliers/:id', element: adminOnly(<SupplierFormPage />) },
      { path: 'plan', element: <WeeklyPlanPage /> },
      { path: 'settings', element: adminOnly(<SettingsPage />) },
      { path: '*', element: <NotFound /> },
    ],
  },
])
