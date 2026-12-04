import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { loadAccounts, saveAccounts, type Accounts } from './lib/store'
import { PlexClient } from './lib/plex'
import { StremioClient } from './lib/stremio'
import { AbsClient, type Session } from './lib/abs'
import type { MediaItem, SourceKind } from './lib/types'

export type Tab = 'couch' | 'movies' | 'shows' | 'books' | 'search' | 'settings'

export type Screen =
  | { name: 'detail'; item: MediaItem }
  | { name: 'book'; id: string }

export interface PlayRequest {
  item: MediaItem
  url: string
  hls: boolean
  startAt: number
  note?: string
  /** A plain file to try if the converted stream can't load. */
  fallback?: string
  stop?: () => void
}

interface AppState {
  accounts: Accounts
  setAccounts: (a: Accounts) => void
  plex?: PlexClient
  stremio?: StremioClient
  abs?: AbsClient
  tab: Tab
  goTab: (t: Tab) => void
  stack: Screen[]
  push: (s: Screen) => void
  pop: () => void
  filter: SourceKind | 'all'
  setFilter: (f: SourceKind | 'all') => void
  playing?: PlayRequest
  setPlaying: (p?: PlayRequest) => void
  pickStream?: MediaItem
  setPickStream: (i?: MediaItem) => void
  play: (item: MediaItem, fromStart?: boolean) => Promise<void>
  playError?: string
  setPlayError: (e?: string) => void
  audio: AudioState
  /** Bumped whenever a tab is chosen, so it reloads at the top. */
  resetKey: number
}

export interface AudioState {
  session?: Session
  starting: boolean
  error?: string
  start: (itemId: string, episodeId?: string) => Promise<void>
  stop: () => void
  /** Set by the audio player once it mounts. */
  register: (api: { stop: () => void }) => void
  setSession: (s?: Session) => void
}

const Ctx = createContext<AppState | null>(null)

export function useApp() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside provider')
  return v
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [accounts, setAccountsState] = useState<Accounts>(loadAccounts)
  const [tab, setTab] = useState<Tab>(() => (loadAccounts().plex || loadAccounts().stremio || loadAccounts().abs ? 'couch' : 'settings'))
  const [stack, setStack] = useState<Screen[]>([])
  const [filter, setFilter] = useState<SourceKind | 'all'>('all')
  const [playing, setPlaying] = useState<PlayRequest>()
  const [pickStream, setPickStream] = useState<MediaItem>()
  const [playError, setPlayError] = useState<string>()
  const [resetKey, setResetKey] = useState(0)
  const [session, setSession] = useState<Session>()
  const [starting, setStarting] = useState(false)
  const [audioError, setAudioError] = useState<string>()
  const audioApi = useRef<{ stop: () => void }>()

  const setAccounts = useCallback((a: Accounts) => {
    saveAccounts(a)
    setAccountsState(a)
  }, [])

  const plex = useMemo(() => (accounts.plex ? new PlexClient(accounts.plex) : undefined), [accounts.plex])
  const stremio = useMemo(() => (accounts.stremio ? new StremioClient(accounts.stremio) : undefined), [accounts.stremio])
  const abs = useMemo(() => (accounts.abs ? new AbsClient(accounts.abs) : undefined), [accounts.abs])

  const goTab = useCallback((t: Tab) => {
    setTab(t)
    setStack([])
    setResetKey(k => k + 1)
    window.scrollTo(0, 0)
  }, [])

  const play = useCallback(
    async (item: MediaItem, fromStart = false) => {
      setPlayError(undefined)
      if (item.source === 'stremio') {
        setPickStream(item)
        return
      }
      if (!plex) return
      try {
        const startAt = fromStart ? 0 : item.position ?? 0
        // The whole film is in the playlist, so the player seeks to the saved place itself.
        const { url, stop } = await plex.streamURL(item, 0)
        setPlaying({ item, url, hls: true, startAt, stop })
      } catch (e: any) {
        setPlayError(e.message)
      }
    },
    [plex]
  )

  const audio: AudioState = {
    session,
    starting,
    error: audioError,
    setSession,
    register: api => {
      audioApi.current = api
    },
    stop: () => audioApi.current?.stop(),
    start: async (itemId, episodeId) => {
      if (!abs) return
      setStarting(true)
      setAudioError(undefined)
      try {
        audioApi.current?.stop()
        setSession(await abs.startSession(itemId, episodeId))
      } catch (e: any) {
        setAudioError(e.message)
      } finally {
        setStarting(false)
      }
    }
  }

  const value: AppState = {
    accounts,
    setAccounts,
    plex,
    stremio,
    abs,
    tab,
    goTab,
    stack,
    push: s => {
      setStack(st => [...st, s])
      window.scrollTo(0, 0)
    },
    pop: () => setStack(st => st.slice(0, -1)),
    filter,
    setFilter,
    playing,
    setPlaying,
    pickStream,
    setPickStream,
    play,
    playError,
    setPlayError,
    audio,
    resetKey
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
