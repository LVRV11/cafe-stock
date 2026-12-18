import i18n from '@/i18n'
import { formatShortDate } from '@/lib/format'

export interface OrderLineForText {
  name: string
  unit: string
  packSize: number
  qty: number
}

const n = (x: number) => String(Number(x.toFixed(3)))

/** One line as people type it into a supplier's app: packs first, then the total. */
export function lineText(l: OrderLineForText): string {
  const unit = i18n.t(`units.${l.unit}`)
  const packs = l.qty / l.packSize
  if (l.packSize !== 1 && Math.abs(packs - Math.round(packs)) < 1e-9) {
    return `${l.name}: ${Math.round(packs)} × ${n(l.packSize)} ${unit} (${n(l.qty)} ${unit})`
  }
  return `${l.name}: ${n(l.qty)} ${unit}`
}

/** Plain-text order list to paste into the supplier's own ordering app. */
export function orderText(o: { supplierName: string; deliveryDate: string; number?: string; lines: OrderLineForText[] }): string {
  const head = `${o.supplierName} · ${i18n.t('orders.deliveryOn', { date: formatShortDate(o.deliveryDate) })}${o.number ? ` · ${o.number}` : ''}`
  const lines = o.lines.filter((l) => l.qty > 0).sort((a, b) => a.name.localeCompare(b.name)).map(lineText)
  return [head, ...lines].join('\n')
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older browsers / insecure context: fall back to a hidden textarea.
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

/** Several orders in one message, e.g. everything to order today. */
export function ordersText(orders: Parameters<typeof orderText>[0][], title?: string): string {
  const parts = orders.filter((o) => o.lines.some((l) => l.qty > 0)).map(orderText)
  return [title, ...parts].filter(Boolean).join('\n\n')
}

/**
 * Opens the phone's share sheet (WhatsApp, Telegram, mail…) where the browser
 * supports it; otherwise opens WhatsApp with the text ready to send.
 * Nothing is sent without the person pressing Send in that app.
 */
export async function shareText(text: string): Promise<'shared' | 'cancelled' | 'whatsapp'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled'
    }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  return 'whatsapp'
}
