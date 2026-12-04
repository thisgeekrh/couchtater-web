import { fetchJSON, query } from './http'
import type { MediaItem, MediaKind, Row } from './types'
import { deviceId, type PlexAccount, type PlexServerInfo } from './store'

const PRODUCT = 'Couch Tater'

function headers(token?: string): Record<string, string> {
  const h: Record<string, string> = {
    Accept: 'application/json',
    'X-Plex-Product': PRODUCT,
    'X-Plex-Version': '1.0',
    'X-Plex-Client-Identifier': deviceId(),
    'X-Plex-Platform': 'Chrome',
    'X-Plex-Device': 'Tesla',
    'X-Plex-Device-Name': 'Couch Tater (car)'
  }
  if (token) h['X-Plex-Token'] = token
  return h
}

// MARK: Sign in with your phone

export interface PlexPin {
  id: number
  code: string
  authToken?: string | null
}

export async function createPin(): Promise<PlexPin> {
  return fetchJSON('https://plex.tv/api/v2/pins?strong=true', { method: 'POST', headers: headers() })
}

export async function checkPin(id: number): Promise<PlexPin> {
  return fetchJSON(`https://plex.tv/api/v2/pins/${id}`, { headers: headers() })
}

/** Plex's sign-in page for the code. Opened on the phone by scanning the QR code. */
export function authURL(pin: PlexPin) {
  const q = query({
    clientID: deviceId(),
    code: pin.code,
    'context[device][product]': PRODUCT,
    'context[device][platform]': 'Chrome',
    'context[device][device]': 'Tesla'
  })
  return `https://app.plex.tv/auth#?${q}`
}

/** Every server the account can use (its own and shared ones), with secure addresses only. */
export async function loadServers(accountToken: string): Promise<PlexServerInfo[]> {
  const list = await fetchJSON<any[]>(
    'https://clients.plex.tv/api/v2/resources?includeHttps=1&includeRelay=1&includeIPv6=0',
    { headers: headers(accountToken) }
  )
  return list
    .filter(r => String(r.provides ?? '').includes('server'))
    .map(r => ({
      id: r.clientIdentifier,
      name: r.name,
      accessToken: r.accessToken ?? accountToken,
      // A secure web page can only talk to secure (https) addresses.
      connections: (r.connections ?? [])
        .filter((c: any) => String(c.uri).startsWith('https://'))
        .map((c: any) => ({ uri: c.uri, local: !!c.local, relay: !!c.relay }))
    }))
    .filter(s => s.connections.length > 0)
}

// MARK: Talking to a server

const working = new Map<string, string>()
const bad = new Map<string, Set<string>>()

async function baseFor(server: PlexServerInfo): Promise<string> {
  const known = working.get(server.id)
  if (known) return known
  const skip = bad.get(server.id) ?? new Set()
  const candidates = server.connections
    .filter(c => !skip.has(c.uri))
    .sort((a, b) => Number(a.relay) - Number(b.relay) || Number(b.local) - Number(a.local))
  const tries = candidates.map(async c => {
    await fetchJSON(`${c.uri}/identity`, { headers: headers(server.accessToken), timeout: 6000 })
    return c
  })
  // The first non-relay address to answer wins; a relay only if nothing else does.
  const winner = await Promise.any(tries).catch(() => null)
  if (!winner) throw new Error(`Couldn't reach ${server.name}. Check that it's on and allows remote access.`)
  working.set(server.id, winner.uri)
  return winner.uri
}

async function get<T = any>(server: PlexServerInfo, path: string, params: Record<string, string | number | undefined> = {}) {
  const q = query(params)
  for (let attempt = 0; attempt < 2; attempt++) {
    const base = await baseFor(server)
    try {
      return await fetchJSON<T>(`${base}${path}${q ? (path.includes('?') ? '&' : '?') + q : ''}`, {
        headers: headers(server.accessToken)
      })
    } catch (e) {
      // Set the address aside and try the server's next one.
      working.delete(server.id)
      const set = bad.get(server.id) ?? new Set<string>()
      set.add(base)
      bad.set(server.id, set)
      if (attempt === 1) throw e
    }
  }
  throw new Error('unreachable')
}

function imageURL(base: string, token: string, path: string | undefined, w: number, h: number) {
  if (!path) return undefined
  return `${base}/photo/:/transcode?${query({ width: w, height: h, minSize: 1, upscale: 1, url: path, 'X-Plex-Token': token })}`
}

function convert(server: PlexServerInfo, base: string, m: any): MediaItem {
  const kinds: Record<string, MediaKind> = { movie: 'movie', show: 'show', season: 'season', episode: 'episode' }
  const kind = kinds[m.type] ?? 'movie'
  const posterPath = kind === 'episode' ? m.grandparentThumb ?? m.parentThumb ?? m.thumb : m.thumb ?? m.parentThumb
  const leaves = Number(m.leafCount ?? 0)
  return {
    source: 'plex',
    key: `${server.id}/${m.ratingKey}`,
    kind,
    title: m.title ?? 'Untitled',
    year: m.year,
    overview: m.summary || undefined,
    poster: imageURL(base, server.accessToken, posterPath, 360, 540),
    backdrop: imageURL(base, server.accessToken, m.art ?? m.grandparentArt, 1600, 900),
    thumb: kind === 'episode' ? imageURL(base, server.accessToken, m.thumb, 560, 316) : imageURL(base, server.accessToken, m.art, 560, 316),
    duration: m.duration ? m.duration / 1000 : undefined,
    position: m.viewOffset ? m.viewOffset / 1000 : undefined,
    watched: leaves > 0 ? Number(m.viewedLeafCount ?? 0) === leaves : Number(m.viewCount ?? 0) > 0,
    showTitle: m.grandparentTitle ?? (kind === 'season' ? m.parentTitle : undefined),
    showKey: m.grandparentRatingKey ? `${server.id}/${m.grandparentRatingKey}` : m.parentRatingKey && kind === 'season' ? `${server.id}/${m.parentRatingKey}` : undefined,
    season: kind === 'episode' ? m.parentIndex : kind === 'season' ? m.index : undefined,
    episode: kind === 'episode' ? m.index : undefined,
    genres: (m.Genre ?? []).map((g: any) => g.tag),
    rating: m.contentRating
  }
}

function split(key: string) {
  const i = key.indexOf('/')
  return { serverId: key.slice(0, i), ratingKey: key.slice(i + 1) }
}

export class PlexClient {
  constructor(public account: PlexAccount) {}

  private server(id: string) {
    const s = this.account.servers.find(s => s.id === id)
    if (!s) throw new Error('That Plex server is no longer connected.')
    return s
  }

  private async items(server: PlexServerInfo, path: string, params: Record<string, string | number | undefined> = {}) {
    const json = await get(server, path, params)
    const base = await baseFor(server)
    return (json?.MediaContainer?.Metadata ?? []).map((m: any) => convert(server, base, m)) as MediaItem[]
  }

  async libraries(server: PlexServerInfo) {
    const json = await get(server, '/library/sections')
    return (json?.MediaContainer?.Directory ?? [])
      .filter((d: any) => d.type === 'movie' || d.type === 'show')
      .map((d: any) => ({ key: d.key as string, title: d.title as string, kind: (d.type === 'movie' ? 'movie' : 'show') as MediaKind }))
      .filter((l: any) => !(this.account.hiddenLibraries ?? []).includes(`${server.id}/${l.key}`))
  }

  /** Continue watching and "New in …" rows from every server. */
  async home(): Promise<{ resume: MediaItem[]; rows: Row[]; errors: string[] }> {
    const errors: string[] = []
    const perServer = await Promise.all(
      this.account.servers.map(async server => {
        try {
          const [resume, libs] = await Promise.all([
            this.items(server, '/hubs/continueWatching/items', { 'X-Plex-Container-Size': 20 }).catch(() => [] as MediaItem[]),
            this.libraries(server)
          ])
          const rows = await Promise.all(
            libs.slice(0, 8).map(async (l: any) => ({
              id: `plex:${server.id}/${l.key}`,
              title: `New in ${l.title}`,
              subtitle: server.name,
              items: await this.items(server, `/library/sections/${l.key}/all`, {
                sort: 'addedAt:desc',
                'X-Plex-Container-Start': 0,
                'X-Plex-Container-Size': 20
              }).catch(() => [])
            }))
          )
          return { resume, rows: rows.filter(r => r.items.length) }
        } catch (e: any) {
          errors.push(`${server.name}: ${e.message}`)
          return { resume: [], rows: [] }
        }
      })
    )
    return {
      resume: perServer.flatMap(s => s.resume),
      rows: perServer.flatMap(s => s.rows),
      errors
    }
  }

  async all(kind: 'movie' | 'show'): Promise<MediaItem[]> {
    const lists = await Promise.all(
      this.account.servers.map(async server => {
        try {
          const libs = (await this.libraries(server)).filter((l: any) => l.kind === kind)
          const chunks = await Promise.all(libs.map((l: any) => this.items(server, `/library/sections/${l.key}/all`, { sort: 'titleSort' })))
          return chunks.flat()
        } catch {
          return []
        }
      })
    )
    return lists.flat()
  }

  async details(item: MediaItem) {
    const { serverId, ratingKey } = split(item.key)
    return (await this.items(this.server(serverId), `/library/metadata/${ratingKey}`))[0] ?? item
  }

  async children(item: MediaItem) {
    const { serverId, ratingKey } = split(item.key)
    return this.items(this.server(serverId), `/library/metadata/${ratingKey}/children`)
  }

  async search(text: string) {
    const lists = await Promise.all(
      this.account.servers.map(async server => {
        try {
          const json = await get(server, '/hubs/search', { query: text, limit: 12 })
          const base = await baseFor(server)
          return (json?.MediaContainer?.Hub ?? [])
            .flatMap((h: any) => h.Metadata ?? [])
            .filter((m: any) => ['movie', 'show', 'episode'].includes(m.type))
            .map((m: any) => convert(server, base, m)) as MediaItem[]
        } catch {
          return []
        }
      })
    )
    return lists.flat()
  }

  /**
   * An HLS stream Plex converts on the fly to H.264 video and AAC audio, which the car's
   * browser always plays (Plex's own web player works the same way).
   */
  async streamURL(item: MediaItem, offsetSeconds = 0) {
    const { serverId, ratingKey } = split(item.key)
    const server = this.server(serverId)
    const base = await baseFor(server)
    const session = 'ct' + Math.random().toString(36).slice(2)
    const url = `${base}/video/:/transcode/universal/start.m3u8?${query({
      path: `/library/metadata/${ratingKey}`,
      mediaIndex: 0,
      partIndex: 0,
      protocol: 'hls',
      fastSeek: 1,
      directPlay: 0,
      // Always convert the picture to plain 8-bit H.264. Copying the original video (HEVC,
      // 10-bit) gave sound with a black screen in the car's browser.
      directStream: 0,
      directStreamAudio: 0,
      audioBoost: 100,
      subtitles: 'burn',
      offset: Math.floor(offsetSeconds),
      videoQuality: 100,
      maxVideoBitrate: 8000,
      videoResolution: '1920x1080',
      session,
      'X-Plex-Session-Identifier': session,
      'X-Plex-Client-Identifier': deviceId(),
      'X-Plex-Product': PRODUCT,
      'X-Plex-Platform': 'Chrome',
      'X-Plex-Client-Profile-Extra': [
        'add-transcode-target(type=videoProfile&context=streaming&protocol=hls&container=mpegts&videoCodec=h264&audioCodec=aac)',
        'add-limitation(scope=videoCodec&scopeName=h264&type=upperBound&name=video.bitDepth&value=8)',
        'add-limitation(scope=videoCodec&scopeName=h264&type=match&name=video.profile&list=baseline|main|high)'
      ].join('+'),
      'X-Plex-Device': 'Tesla',
      'X-Plex-Token': server.accessToken
    })}`
    const stop = () =>
      fetch(`${base}/video/:/transcode/universal/stop?${query({ session, 'X-Plex-Token': server.accessToken })}`, {
        headers: headers(server.accessToken)
      }).catch(() => {})
    return { url, stop }
  }

  async report(item: MediaItem, state: 'playing' | 'paused' | 'stopped', position: number, duration: number) {
    const { serverId, ratingKey } = split(item.key)
    const server = this.server(serverId)
    await get(server, '/:/timeline', {
      ratingKey,
      key: `/library/metadata/${ratingKey}`,
      state,
      time: Math.floor(position * 1000),
      duration: Math.floor(duration * 1000)
    }).catch(() => {})
    if (duration > 0 && position / duration > 0.92 && state === 'stopped') {
      await get(server, '/:/scrobble', { key: ratingKey, identifier: 'com.plexapp.plugins.library' }).catch(() => {})
    }
  }
}
