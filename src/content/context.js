import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { isSupabaseConfigured } from '../lib/supabaseConfig'
import { contactDefaults, sectionDefaults } from '../data/defaults'
import { DEFAULT_THEME } from './themes'

const emptyContent = {
  contact: contactDefaults,
  sections: sectionDefaults,
  theme: DEFAULT_THEME,
  themeOverrides: {},
  notices: [],
  gallery: [],
  reviews: [],
  // Bez skonfigurowanego Supabase nie ma na co czekać — od razu gotowe.
  ready: !isSupabaseConfigured,
  error: null,
  refresh: () => {},
}

export const ContentContext = createContext(emptyContent)

function withPlainDashes(value) {
  if (typeof value === 'string') return value.replaceAll('\u2014', '-')
  if (Array.isArray(value)) return value.map(withPlainDashes)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, val]) => [key, withPlainDashes(val)]))
  }
  return value
}

export function useContent() {
  return useContext(ContentContext)
}

// Treść sekcji z bazy nadpisuje domyślną pole po polu, więc częściowy zapis
// (albo nowe pole dodane w kodzie) nie wybija strony.
export function useSection(key) {
  const { sections } = useContent()

  return useMemo(
    () => withPlainDashes({ ...(sectionDefaults[key] ?? {}), ...(sections?.[key] ?? {}) }),
    [sections, key],
  )
}

export function useOfferVisible() {
  const offer = useSection('offer')
  return Boolean(offer.visible)
}

export function useContactInfo() {
  const { contact } = useContent()
  return useMemo(() => withPlainDashes(contact), [contact])
}

export function useNotices() {
  const { notices } = useContent()
  const [now, setNow] = useState(() => Date.now())

  // Pasek pojawia się i znika o zadanej godzinie, bez odświeżania strony.
  useEffect(() => {
    const current = Date.now()
    let next = null

    for (const notice of notices ?? []) {
      for (const iso of [notice.starts_at, notice.ends_at]) {
        const time = iso ? new Date(iso).getTime() : NaN
        if (time > current && (next == null || time < next)) next = time
      }
    }

    if (next == null) return undefined

    const id = window.setTimeout(() => setNow(Date.now()), next - current + 200)
    return () => window.clearTimeout(id)
  }, [notices, now])

  return useMemo(
    () => withPlainDashes(notices).filter((notice) => isNoticeVisible(notice, now)),
    [notices, now],
  )
}

export function useGallery() {
  const { gallery } = useContent()
  return useMemo(() => {
    const rows = withPlainDashes(Array.isArray(gallery) ? gallery : [])
    // Kolejność z zapytania (sort_order, potem data) zostaje bez zmian.
    return rows.filter(
      (image) => image && image.is_published !== false && (image.src || image.storage_path),
    )
  }, [gallery])
}

export function useReviews() {
  const { reviews } = useContent()
  return useMemo(() => withPlainDashes(reviews), [reviews])
}

export function isNoticeVisible(notice, now = Date.now()) {
  if (!notice?.is_active) return false
  if (notice.starts_at && new Date(notice.starts_at).getTime() > now) return false
  if (notice.ends_at && new Date(notice.ends_at).getTime() < now) return false
  return true
}

// Aktywny komunikat, który jeszcze się nie skończył — także ten z przyszłą datą startu.
export function isNoticePending(notice, now = Date.now()) {
  if (!notice?.is_active) return false
  if (notice.ends_at && new Date(notice.ends_at).getTime() < now) return false
  return true
}

const LEGACY_PRICING_LABELS = new Map([
  ['stylizacja rzęs', 'Stylizacja Rzęs i Brwi'],
  ['stylizacja rzes', 'Stylizacja Rzęs i Brwi'],
])

const ALPHABETICAL_PRICING_GROUP = 'stylizacja rzęs i brwi'

function shouldSortPricingGroup(group, label) {
  return group?.id === 'rzesy' || label.toLocaleLowerCase('pl') === ALPHABETICAL_PRICING_GROUP
}

export function sortPricingRows(rows) {
  return [...(rows ?? [])].sort((a, b) =>
    String(a?.name ?? '').localeCompare(String(b?.name ?? ''), 'pl', {
      numeric: true,
      sensitivity: 'base',
    }),
  )
}

export function normalizePricingLabel(label) {
  const clean = String(label ?? '').trim()
  if (!clean) return ''
  return LEGACY_PRICING_LABELS.get(clean.toLocaleLowerCase('pl')) ?? clean
}

export function normalizePricingGroups(groups) {
  if (!Array.isArray(groups)) return groups

  const merged = []
  const byLabel = new Map()

  for (const group of groups) {
    if (!group || typeof group !== 'object') continue
    const label = normalizePricingLabel(group.label)
    const key = label.toLocaleLowerCase('pl')
    const rows = Array.isArray(group.rows) ? group.rows : []

    if (key && byLabel.has(key)) {
      const existing = merged[byLabel.get(key)]
      existing.rows = [...existing.rows, ...rows]
    } else {
      if (key) byLabel.set(key, merged.length)
      merged.push({ ...group, label, rows })
    }
  }

  return merged.map((group) =>
    shouldSortPricingGroup(group, group.label) ? { ...group, rows: sortPricingRows(group.rows) } : group,
  )
}
