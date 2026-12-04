export type SourceKind = 'plex' | 'stremio'
export type MediaKind = 'movie' | 'show' | 'season' | 'episode'

/** A movie, show, season or episode from any source. */
export interface MediaItem {
  source: SourceKind
  /** Unique within the source: Plex ratingKey, or Stremio "type|id". */
  key: string
  kind: MediaKind
  title: string
  year?: number
  overview?: string
  poster?: string
  backdrop?: string
  thumb?: string
  duration?: number // seconds
  position?: number // seconds watched
  watched?: boolean
  showTitle?: string
  showKey?: string
  season?: number
  episode?: number
  genres?: string[]
  rating?: string
}

export interface Row {
  id: string
  title: string
  subtitle?: string
  items: MediaItem[]
}

export const itemId = (i: MediaItem) => `${i.source}:${i.key}`

export function sameTitleKey(i: MediaItem) {
  const name = i.title.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')
  if (i.kind === 'episode') return `ep|${(i.showTitle ?? '').toLowerCase()}|${i.season}|${i.episode}`
  return `${i.kind}|${name}|${i.year ?? ''}`
}

export function uniqueTitles(items: MediaItem[]) {
  const seen = new Set<string>()
  return items.filter(i => {
    const k = sameTitleKey(i)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export function roundRobin<T>(lists: T[][]): T[] {
  const out: T[] = []
  const longest = Math.max(0, ...lists.map(l => l.length))
  for (let i = 0; i < longest; i++) for (const l of lists) if (i < l.length) out.push(l[i])
  return out
}

export function timeLeft(seconds: number) {
  const m = Math.round(seconds / 60)
  if (m < 60) return `${m}m left`
  return `${Math.floor(m / 60)}h ${m % 60}m left`
}

export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? h + ':' : ''}${mm}:${String(sec).padStart(2, '0')}`
}
