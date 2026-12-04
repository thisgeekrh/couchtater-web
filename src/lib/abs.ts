import { fetchJSON, query, HttpError } from './http'
import { loadAccounts, saveAccounts } from './store'
import { deviceId, type AbsAccount } from './store'

export interface Book {
  id: string
  title: string
  author?: string
  narrator?: string
  series?: string
  description?: string
  duration: number
  cover?: string
  isPodcast: boolean
  hasAudio: boolean
  currentTime: number
  progress: number
  finished: boolean
  addedAt?: number
}

export interface Chapter {
  start: number
  end: number
  title: string
}

export interface Track {
  startOffset: number
  duration: number
  url: string
}

export interface Session {
  id: string
  itemId: string
  episodeId?: string
  title: string
  author?: string
  cover?: string
  duration: number
  startTime: number
  tracks: Track[]
  chapters: Chapter[]
}

export interface Episode {
  id: string
  title: string
  published?: number
  duration?: number
  description?: string
}

export function normalizeServer(raw: string) {
  let s = raw.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//.test(s)) s = 'https://' + s
  return s
}

export async function login(server: string, username: string, password: string): Promise<AbsAccount> {
  const base = normalizeServer(server)
  if (base.startsWith('http://') && location.protocol === 'https:') {
    throw new Error('The car needs a secure (https://) address for Audiobookshelf.')
  }
  let json: any
  try {
    json = await fetchJSON<any>(`${base}/login`, {
      method: 'POST',
      // Ask for a refresh token too, so the app stays signed in after the access token expires.
      headers: { 'Content-Type': 'application/json', 'x-return-tokens': 'true' },
      body: JSON.stringify({ username, password })
    })
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) throw new Error("Audiobookshelf didn't accept that username and password (401).")
    throw e
  }
  const token = json?.user?.accessToken ?? json?.user?.token
  if (!token) throw new Error("That username and password didn't work.")
  return { server: base, token, refreshToken: json?.user?.refreshToken, username }
}

export class AbsClient {
  constructor(public account: AbsAccount) {}

  private url(path: string, params: Record<string, string | number | undefined> = {}) {
    const q = query(params)
    return `${this.account.server}${path}${q ? '?' + q : ''}`
  }

  private refreshing?: Promise<boolean>

  /** Trades the refresh token for a new access token and saves it. */
  private refresh(): Promise<boolean> {
    if (!this.account.refreshToken) return Promise.resolve(false)
    this.refreshing ??= fetchJSON<any>(`${this.account.server}/auth/refresh`, {
      method: 'POST',
      headers: { 'x-refresh-token': this.account.refreshToken }
    })
      .then(json => {
        const token = json?.user?.accessToken
        if (!token) return false
        this.account.token = token
        if (json?.user?.refreshToken) this.account.refreshToken = json.user.refreshToken
        const all = loadAccounts()
        if (all.abs) saveAccounts({ ...all, abs: { ...all.abs, token: this.account.token, refreshToken: this.account.refreshToken } })
        return true
      })
      .catch(() => false)
      .finally(() => { this.refreshing = undefined })
    return this.refreshing
  }

  /** Runs a request, and once more with a fresh token if Audiobookshelf says the token ran out. */
  private async authed<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run()
    } catch (e) {
      if (e instanceof HttpError && e.status === 401 && (await this.refresh())) return run()
      if (e instanceof HttpError && e.status === 401) throw new Error('Audiobookshelf signed you out. Sign in again in Settings.')
      throw e
    }
  }

  private get<T = any>(path: string, params: Record<string, string | number | undefined> = {}) {
    return this.authed(() => fetchJSON<T>(this.url(path, params), { headers: { Authorization: `Bearer ${this.account.token}` } }))
  }

  private send(path: string, method: string, body: unknown) {
    return this.authed(() => fetchJSON<any>(this.url(path), {
      method,
      headers: { Authorization: `Bearer ${this.account.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }))
  }

  cover(id: string, width = 500) {
    return this.url(`/api/items/${id}/cover`, { width, format: 'jpeg', token: this.account.token })
  }

  /** Audio files are fetched by the audio player, which can't send headers, so the token rides in the address. */
  content(path: string) {
    const sep = path.includes('?') ? '&' : '?'
    return `${this.account.server}${path}${sep}token=${encodeURIComponent(this.account.token)}`
  }

  async libraries(): Promise<{ id: string; name: string; isPodcast: boolean }[]> {
    const json = await this.get('/api/libraries')
    return (json?.libraries ?? []).map((l: any) => ({ id: l.id, name: l.name, isPodcast: l.mediaType === 'podcast' }))
  }

  async progress(): Promise<Record<string, any>> {
    const me = await this.get('/api/me').catch(() => null)
    const out: Record<string, any> = {}
    for (const p of me?.mediaProgress ?? []) if (p.libraryItemId && !p.episodeId) out[p.libraryItemId] = p
    return out
  }

  private book(raw: any, progress: Record<string, any>): Book {
    const media = raw.media ?? {}
    const meta = media.metadata ?? {}
    const p = progress[raw.id]
    const isPodcast = raw.mediaType === 'podcast'
    const tracks = media.numTracks ?? media.numAudioFiles ?? (media.audioFiles?.length ?? 0)
    return {
      id: raw.id,
      title: meta.title ?? 'Untitled',
      author: meta.authorName ?? meta.author,
      narrator: meta.narratorName,
      series: meta.seriesName,
      description: meta.description,
      duration: media.duration ?? 0,
      cover: media.coverPath !== undefined ? this.cover(raw.id) : undefined,
      isPodcast,
      hasAudio: isPodcast || tracks > 0 || (media.duration ?? 0) > 0,
      currentTime: p?.currentTime ?? 0,
      progress: p?.progress ?? 0,
      finished: !!p?.isFinished,
      addedAt: raw.addedAt
    }
  }

  async items(libraryId: string): Promise<Book[]> {
    const [json, progress] = await Promise.all([
      this.get(`/api/libraries/${libraryId}/items`, { limit: 500, sort: 'media.metadata.title', minified: 1 }),
      this.progress()
    ])
    return (json?.results ?? []).map((r: any) => this.book(r, progress))
  }

  async search(text: string): Promise<Book[]> {
    const [libs, progress] = await Promise.all([this.libraries(), this.progress()])
    const found: Book[] = []
    for (const l of libs) {
      const json = await this.get(`/api/libraries/${l.id}/search`, { q: text, limit: 25 }).catch(() => null)
      for (const key of ['book', 'podcast']) for (const m of json?.[key] ?? []) if (m.libraryItem) found.push(this.book(m.libraryItem, progress))
    }
    return found.filter((b, i) => found.findIndex(x => x.id === b.id) === i)
  }

  async details(id: string): Promise<{ book: Book; chapters: Chapter[]; episodes: Episode[] }> {
    const [raw, progress] = await Promise.all([this.get(`/api/items/${id}`, { expanded: 1 }), this.progress()])
    const media = raw.media ?? {}
    return {
      book: this.book(raw, progress),
      chapters: (media.chapters ?? []).map((c: any, i: number) => ({ start: c.start, end: c.end, title: c.title ?? `Chapter ${i + 1}` })),
      episodes: (media.episodes ?? [])
        .map((e: any) => ({ id: e.id, title: e.title, published: e.publishedAt, duration: e.audioFile?.duration ?? e.duration, description: e.subtitle }))
        .sort((a: Episode, b: Episode) => (b.published ?? 0) - (a.published ?? 0))
    }
  }

  async startSession(itemId: string, episodeId?: string): Promise<Session> {
    const raw = await this.send(episodeId ? `/api/items/${itemId}/play/${episodeId}` : `/api/items/${itemId}/play`, 'POST', {
      deviceInfo: { clientName: 'Couch Tater (car)', deviceId: deviceId(), clientVersion: '1.0' },
      forceDirectPlay: false,
      forceTranscode: false,
      supportedMimeTypes: ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/flac', 'audio/ogg', 'audio/wav', 'audio/webm'],
      mediaPlayer: 'html5'
    })
    const tracks: Track[] = (raw.audioTracks ?? [])
      .filter((t: any) => t.contentUrl)
      .map((t: any) => ({ startOffset: t.startOffset ?? 0, duration: t.duration ?? 0, url: this.content(t.contentUrl) }))
      .sort((a: Track, b: Track) => a.startOffset - b.startOffset)
    return {
      id: raw.id,
      itemId,
      episodeId,
      title: raw.displayTitle ?? 'Untitled',
      author: raw.displayAuthor,
      cover: this.cover(itemId),
      duration: raw.duration ?? tracks.reduce((s, t) => s + t.duration, 0),
      startTime: raw.currentTime ?? 0,
      tracks,
      chapters: (raw.chapters ?? []).map((c: any, i: number) => ({ start: c.start, end: c.end, title: c.title ?? `Chapter ${i + 1}` }))
    }
  }

  sync(s: Session, currentTime: number, listened: number) {
    return this.send(`/api/session/${s.id}/sync`, 'POST', { currentTime, timeListened: listened, duration: s.duration }).catch(() => {})
  }

  close(s: Session, currentTime: number, listened: number) {
    return this.send(`/api/session/${s.id}/close`, 'POST', { currentTime, timeListened: listened, duration: s.duration }).catch(() => {})
  }
}
