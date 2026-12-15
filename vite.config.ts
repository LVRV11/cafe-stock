import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      // Shared business logic, also used by Supabase Edge Functions.
      '@domain': path.resolve(import.meta.dirname, './supabase/functions/_shared/domain'),
    },
  },
})
