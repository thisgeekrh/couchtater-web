import { fetchJSON } from './http'
import { getPref } from './store'
import type { MediaItem, Row } from './types'
import type { StremioAccount } from './store'

const API = 'https://api.strem.io/api/'

async function call(method: string, body: Record<string, unknown>) {
  const json = await fetchJSON<any>(API + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (json?.error) throw new Error(json.error.message ?? 'Stremio said no.')
  return json?.result ?? {}
}

export async function login(email: string, password: string): Promise<StremioAccount> {
  const result = await call('login', { type: 'Login', email, password, facebook: false })
  if (!result.authKey) throw new Error("That email and password didn't work.")
  return { authKey: result.authKey, email }
}

export interface Catalog {
  type: string
  id: string
  name: string
  searchable: boolean
  needsExtra: boolean
}

export interface Addon {
  name: string
  base: string
  types: string[]
  resources: string[]
  catalogs: Catalog[]
}

function fromManifest(manifest: any, transportUrl: string): Addon {
  const resources = (manifest.resources ?? []).map((r: any) => (typeof r === 'string' ? r : r?.name)).filter(Boolean)
  const catalogs = (manifest.catalogs ?? []).map((c: any) => {
    const extras = c.extra ?? []
    const names = [...extras.map((e: any) => e.name), ...(c.extraSupported ?? [])]
    const required = [...extras.filter((e: any) => e.isRequired).map((e: any) => e.name), ...(c.extraRequired ?? [])]
    return { type: c.type, id: c.id, name: c.name ?? c.id, searchable: names.includes('search'), needsExtra: required.length > 0 }
  })
  return {
    name: manifest.name ?? transportUrl,
    base: transportUrl.replace(/\/manifest\.json$/, '').replace(/\/+$/, ''),
    types: manifest.types ?? [],
    resources,
    catalogs
  }
}

export interface Stream {
  addon: string
  title: string
  detail: string
  url?: string
  infoHash?: string
  fileIdx?: number
  quality?: string
  size?: string
  sizeBytes?: number
  cached: boolean
  /** Likely to play straight in a web browser without converting. */
  webFriendly: boolean
  /** Can be converted by Real-Debrid into a stream every browser plays. */
  realDebrid?: { key: string; infoHash: string; fileIdx?: number }
}

/** Torrentio's Real-Debrid links carry the RD key, the torrent and the file in the path. */
function realDebridFromURL(url?: string) {
  if (!url) return undefined
  const m = url.match(/\/resolve\/realdebrid\/([^/]+)\/([a-f0-9]{40})\/[^/]*\/(\d+|null|undefined)?/i)
  if (!m) return undefined
  const idx = Number(m[3])
  return { key: decodeURIComponent(m[1]), infoHash: m[2].toLowerCase(), fileIdx: Number.isFinite(idx) ? idx : undefined }
}

function toStream(s: any, addon: string, rdToken?: string): Stream | undefined {
  if (!s.url && !s.infoHash) return undefined
  const name = String(s.name ?? addon).replace(/\n/g, ' ')
  const text = String(s.title ?? s.description ?? s.behaviorHints?.filename ?? '')
  const all = (name + ' ' + text).toLowerCase()
  const quality = /2160|4k/.test(all) ? '4K' : /1080/.test(all) ? '1080p' : /720/.test(all) ? '720p' : /480/.test(all) ? '480p' : undefined
  const sizeMatch = text.match(/(\d+(?:\.\d+)?)\s?(GB|MB)/i)
  const sizeBytes = sizeMatch ? Number(sizeMatch[1]) * (sizeMatch[2].toUpperCase() === 'GB' ? 1e9 : 1e6) : undefined
  const fromURL = realDebridFromURL(s.url)
  const rd = fromURL ?? (s.infoHash && rdToken ? { key: rdToken, infoHash: s.infoHash, fileIdx: s.fileIdx } : undefined)
  const webFriendly = /\.mp4|x264|h\.?264|avc/.test(all) && !/hevc|x265|h\.?265|10bit|dts|truehd|atmos|eac3|ddp|dd\+|ac3/.test(all)
  return {
    addon,
    title: text.split('\n')[0] || name,
    detail: name,
    url: s.url,
    infoHash: s.infoHash,
    fileIdx: s.fileIdx,
    quality,
    size: sizeMatch ? sizeMatch[0] : undefined,
    sizeBytes,
    cached: /rd\+|⚡|cached/i.test(name),
    webFriendly,
    realDebrid: rd
  }
}

const RD = 'https://api.real-debrid.com/rest/1.0'

/**
 * Real-Debrid accepts its token in the address. Sending it that way (with a plain form body)
 * keeps the request "simple", so the car's browser doesn't first ask Real-Debrid for
 * permission, which it doesn't answer.
 */
/** The Real-Debrid helper from Settings, if one is set, else Real-Debrid itself. */
/** Couch Tater's own Real-Debrid helper, used unless Settings names a different one. */
export const DEFAULT_RD_HELPER = 'https://couchtater-rd.matt-e38.workers.dev'

function rdBase() {
  const helper = (String(getPref('rdHelper', '') || '').trim() || DEFAULT_RD_HELPER).replace(/\/+$/, '')
  return helper ? `${helper}/rest/1.0` : RD
}

async function rd(path: string, token: string, form?: Record<string, string>) {
  const sep = path.includes('?') ? '&' : '?'
  return fetchJSON<any>(`${rdBase()}${path}${sep}auth_token=${encodeURIComponent(token)}`, {
    method: form ? 'POST' : 'GET',
    body: form ? new URLSearchParams(form) : undefined,
    timeout: 15000
  })
}

/**
 * Asks Real-Debrid for a ready-made stream of the file, converted to H.264 video and AAC audio
 * (HLS), which plays in any browser whatever the original file is (MKV, HEVC, Dolby, DTS…).
 */
async function realDebridStream(r: { key: string; infoHash: string; fileIdx?: number }): Promise<{ hls?: string; direct?: string }> {
  const added = await rd('/torrents/addMagnet', r.key, { magnet: `magnet:?xt=urn:btih:${r.infoHash}` })
  if (!added?.id) throw new Error("Real-Debrid wouldn't take this one.")
  await rd(`/torrents/selectFiles/${added.id}`, r.key, { files: r.fileIdx != null ? String(r.fileIdx + 1) : 'all' }).catch(() => {})
  for (let i = 0; i < 8; i++) {
    const info = await rd(`/torrents/info/${added.id}`, r.key)
    if (info?.status === 'downloaded' && info.links?.[0]) {
      const un = await rd('/unrestrict/link', r.key, { link: info.links[0] })
      let hls: string | undefined
      if (un?.id && un.streamable) {
        const t = await rd(`/streaming/transcode/${un.id}`, r.key).catch(() => null)
        hls = t?.apple?.full ?? t?.apple?.[Object.keys(t?.apple ?? {})[0]]
      }
      return { hls, direct: un?.download }
    }
    if (['magnet_error', 'error', 'virus', 'dead'].includes(info?.status)) throw new Error(`Real-Debrid can't get this one (${info.status}). Try another stream.`)
    await new Promise(res => setTimeout(res, 1500))
  }
  throw new Error("Real-Debrid doesn't have this one ready yet. Pick one marked Cached.")
}

export class StremioClient {
  private addonsCache?: Addon[]
  private metaCache = new Map<string, any>()
  private library?: Record<string, any>

  constructor(public account: StremioAccount) {}

  async addons(): Promise<Addon[]> {
    if (this.addonsCache) return this.addonsCache
    const result = await call('addonCollectionGet', { type: 'AddonCollectionGet', authKey: this.account.authKey, update: true })
    this.addonsCache = (result.addons ?? []).filter((a: any) => a.transportUrl).map((a: any) => fromManifest(a.manifest ?? {}, a.transportUrl))
    return this.addonsCache!
  }

  private async resource(addon: Addon, resource: string, type: string, id: string, extra?: string, timeout = 15000) {
    const path = `${addon.base}/${resource}/${type}/${encodeURIComponent(id)}${extra ? '/' + extra : ''}.json`
    return fetchJSON<any>(path, { timeout })
  }

  private convert(m: any): MediaItem {
    const kind = m.type === 'series' ? 'show' : 'movie'
    const year = parseInt(String(m.releaseInfo ?? m.year ?? '').slice(0, 4))
    const minutes = parseInt(String(m.runtime ?? '').replace(/\D/g, ''))
    const item: MediaItem = {
      source: 'stremio',
      key: `${m.type}|${m.id}`,
      kind,
      title: m.name ?? 'Untitled',
      year: Number.isFinite(year) ? year : undefined,
      overview: m.description,
      poster: m.poster,
      backdrop: m.background,
      thumb: m.background,
      duration: Number.isFinite(minutes) ? minutes * 60 : undefined,
      genres: m.genres ?? m.genre
    }
    return this.applyProgress(item)
  }

  private convertVideo(v: any, m: any): MediaItem {
    return this.applyProgress({
      source: 'stremio',
      key: `series|${v.id}`,
      kind: 'episode',
      title: v.title ?? v.name ?? `Episode ${v.episode}`,
      overview: v.overview ?? v.description,
      poster: m.poster,
      backdrop: m.background,
      thumb: v.thumbnail ?? m.background,
      showTitle: m.name,
      showKey: `series|${m.id}`,
      season: v.season,
      episode: v.episode
    })
  }

  private applyProgress(item: MediaItem): MediaItem {
    const [, id] = item.key.split('|')
    const base = id.split(':')[0]
    const entry = this.library?.[base]
    if (!entry) return item
    const state = entry.state ?? {}
    const matches = item.kind === 'movie' || (item.kind === 'episode' && state.video_id === id)
    if (matches && state.timeOffset > 30000) {
      item.position = state.timeOffset / 1000
      if (state.duration) item.duration = state.duration / 1000
    }
    return item
  }

  async loadLibrary(force = false) {
    if (this.library && !force) return this.library
    const result = await call('datastoreGet', { authKey: this.account.authKey, collection: 'libraryItem', ids: [], all: true }).catch(() => [])
    const map: Record<string, any> = {}
    for (const e of Array.isArray(result) ? result : []) if (e?._id) map[e._id] = e
    this.library = map
    return map
  }

  async meta(type: string, id: string) {
    const k = `${type}|${id}`
    if (this.metaCache.has(k)) return this.metaCache.get(k)
    const addons = (await this.addons()).filter(a => a.resources.includes('meta') && (!a.types.length || a.types.includes(type)))
    addons.sort((a, b) => Number(b.base.includes('cinemeta')) - Number(a.base.includes('cinemeta')))
    if (!addons.some(a => a.base.includes('cinemeta'))) {
      addons.push({ name: 'Cinemeta', base: 'https://v3-cinemeta.strem.io', types: ['movie', 'series'], resources: ['meta'], catalogs: [] })
    }
    for (const addon of addons) {
      if (addon.base.includes('cinemeta') && !id.startsWith('tt')) continue
      try {
        const json = await this.resource(addon, 'meta', type, id, undefined, 12000)
        if (json?.meta) {
          this.metaCache.set(k, json.meta)
          return json.meta
        }
      } catch {
        /* try the next add-on */
      }
    }
    throw new Error("None of your add-ons could describe this title.")
  }

  async home(): Promise<{ resume: MediaItem[]; rows: Row[] }> {
    const [addons, library] = await Promise.all([this.addons(), this.loadLibrary(true)])
    const entries = Object.values(library).filter((e: any) => !e.removed || (e.state?.timeOffset ?? 0) > 0)
    const resume = entries
      .filter((e: any) => (e.state?.timeOffset ?? 0) > 30000 && !(e.state?.timeOffset >= (e.state?.duration ?? 1) * 0.92))
      .sort((a: any, b: any) => String(b.state?.lastWatched ?? b._mtime).localeCompare(String(a.state?.lastWatched ?? a._mtime)))
      .slice(0, 12)
      .map((e: any) =>
        this.applyProgress({
          source: 'stremio',
          key: e.type === 'series' && e.state?.video_id ? `series|${e.state.video_id}` : `${e.type}|${e._id}`,
          kind: e.type === 'series' && e.state?.video_id ? 'episode' : 'movie',
          title: e.name,
          showTitle: e.type === 'series' ? e.name : undefined,
          showKey: e.type === 'series' ? `series|${e._id}` : undefined,
          poster: e.poster,
          thumb: e.background ?? e.poster
        })
      )
    const mine = Object.values(library)
      .filter((e: any) => !e.removed && !e.temp)
      .sort((a: any, b: any) => String(b._mtime).localeCompare(String(a._mtime)))
      .map((e: any) => ({ source: 'stremio', key: `${e.type}|${e._id}`, kind: e.type === 'series' ? 'show' : 'movie', title: e.name, poster: e.poster }) as MediaItem)
    const rows: Row[] = []
    if (mine.length) rows.push({ id: 'stremio:library', title: 'My Stremio Library', items: mine.slice(0, 30) })
    const catalogs = addons.flatMap(a =>
      a.catalogs.filter(c => !c.needsExtra && (c.type === 'movie' || c.type === 'series')).map(c => ({ a, c }))
    )
    const loaded = await Promise.all(
      catalogs.slice(0, 10).map(async ({ a, c }) => {
        try {
          const json = await this.resource(a, 'catalog', c.type, c.id)
          const label = c.type === 'movie' ? 'Movies' : 'Series'
          return {
            id: `stremio:${a.base}|${c.type}|${c.id}`,
            title: c.name.toLowerCase().includes(label.toLowerCase()) ? c.name : `${c.name} ${label}`,
            subtitle: a.name,
            items: (json?.metas ?? []).slice(0, 30).map((m: any) => this.convert(m))
          } as Row
        } catch {
          return undefined
        }
      })
    )
    rows.push(...(loaded.filter(r => r && r.items.length) as Row[]))
    return { resume, rows }
  }

  async all(kind: 'movie' | 'show'): Promise<MediaItem[]> {
    const type = kind === 'movie' ? 'movie' : 'series'
    const addons = await this.addons()
    const catalogs = addons.flatMap(a => a.catalogs.filter(c => c.type === type && !c.needsExtra).map(c => ({ a, c }))).slice(0, 4)
    const lists = await Promise.all(
      catalogs.map(async ({ a, c }) => {
        const json = await this.resource(a, 'catalog', c.type, c.id).catch(() => null)
        return (json?.metas ?? []).map((m: any) => this.convert(m)) as MediaItem[]
      })
    )
    return lists.flat()
  }

  async details(item: MediaItem): Promise<MediaItem> {
    const [type, id] = item.key.split('|')
    if (item.kind !== 'movie' && item.kind !== 'show') return item
    await this.loadLibrary()
    return this.convert(await this.meta(type, id))
  }

  async seasons(show: MediaItem) {
    const [, id] = show.key.split('|')
    const m = await this.meta('series', id)
    const videos: any[] = m.videos ?? []
    const numbers = [...new Set(videos.map(v => v.season).filter((s: any) => s != null))].sort((a: any, b: any) => (a || 999) - (b || 999)) as number[]
    return numbers.map(n => ({
      number: n,
      title: n === 0 ? 'Specials' : `Season ${n}`,
      episodes: videos
        .filter(v => v.season === n)
        .sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0))
        .map(v => this.convertVideo(v, m))
    }))
  }

  async search(text: string) {
    const addons = (await this.addons()).slice().sort((a, b) => Number(b.base.includes('cinemeta')) - Number(a.base.includes('cinemeta')))
    for (const a of addons) {
      const cats = a.catalogs.filter(c => c.searchable && (c.type === 'movie' || c.type === 'series'))
      if (!cats.length) continue
      const lists = await Promise.all(
        cats.map(c => this.resource(a, 'catalog', c.type, c.id, `search=${encodeURIComponent(text)}`).catch(() => null))
      )
      const found = lists.flatMap(j => (j?.metas ?? []).map((m: any) => this.convert(m)))
      if (found.length) return found as MediaItem[]
    }
    return []
  }

  async streams(item: MediaItem): Promise<{ streams: Stream[]; asked: { addon: string; count: number; problem?: string }[] }> {
    const [type, id] = item.key.split('|')
    const addons = (await this.addons()).filter(a => a.resources.includes('stream') && (!a.types.length || a.types.includes(type)))
    const asked: { addon: string; count: number; problem?: string }[] = []
    const lists = await Promise.all(
      addons.map(async a => {
        try {
          const json = await this.resource(a, 'stream', type, id, undefined, 30000)
          const list = (json?.streams ?? []).map((s: any) => toStream(s, a.name, this.account.realDebridToken)).filter(Boolean) as Stream[]
          asked.push({ addon: a.name, count: list.length })
          return list
        } catch (e: any) {
          asked.push({ addon: a.name, count: 0, problem: e.message })
          return []
        }
      })
    )
    const rank = (s: Stream) =>
      (s.realDebrid ? 2000 : 0) + (s.cached ? 1000 : 0) + (s.webFriendly ? 500 : 0) +
      (({ '1080p': 300, '720p': 250, '4K': 150, '480p': 100 } as Record<string, number | undefined>)[s.quality ?? ''] ?? 50)
    return { streams: lists.flat().sort((a, b) => rank(b) - rank(a)), asked }
  }

  /** The link to play: Real-Debrid's browser-ready stream when possible, else the file itself. */
  async resolve(s: Stream): Promise<{ url: string; hls: boolean; note?: string; fallback?: string }> {
    if (s.realDebrid) {
      try {
        const r = await realDebridStream(s.realDebrid)
        if (r.hls) return { url: r.hls, hls: true, fallback: r.direct }
        if (r.direct) return { url: r.direct, hls: false, note: "Real-Debrid couldn't convert this one, so it plays as-is." }
      } catch (e) {
        // Fall back to the add-on's own link, which the video player can open directly.
        if (!s.url) throw e
        const why = e instanceof Error ? e.message : String(e)
        const tip = /couldn't reach/i.test(why) ? ' The Real-Debrid helper may be down; check the address in Settings.' : ''
        return { url: s.url, hls: false, note: `Real-Debrid: ${why}.${tip} Trying the original link.` }
      }
    }
    if (s.url) return { url: s.url, hls: /\.m3u8(\?|$)/.test(s.url) }
    throw new Error('This result is a torrent. Add your Real-Debrid token in Settings to play it.')
  }

  /** Saves the place in Stremio, like the Stremio apps do. */
  async saveProgress(item: MediaItem, position: number, duration: number) {
    const [type, fullId] = item.key.split('|')
    const baseId = fullId.split(':')[0]
    const library = await this.loadLibrary()
    const now = new Date().toISOString()
    const entry = library[baseId] ?? {
      _id: baseId,
      type: item.kind === 'episode' ? 'series' : type,
      name: item.kind === 'episode' ? item.showTitle ?? item.title : item.title,
      poster: item.poster ?? '',
      posterShape: 'poster',
      removed: true,
      temp: true,
      _ctime: now,
      state: {}
    }
    entry.state = {
      ...(entry.state ?? {}),
      timeOffset: Math.floor(position * 1000),
      duration: Math.floor(duration * 1000),
      video_id: item.kind === 'episode' ? fullId : entry.state?.video_id,
      lastWatched: now
    }
    entry._mtime = now
    library[baseId] = entry
    await call('datastorePut', { authKey: this.account.authKey, collection: 'libraryItem', changes: [entry] }).catch(() => {})
  }
}
