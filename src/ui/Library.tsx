import { useEffect, useState } from 'react'
import { useApp } from '../state'
import { uniqueTitles, type MediaItem } from '../lib/types'
import { PosterCard, SourceSwitcher, Spinner } from './parts'

const cache: Record<string, MediaItem[]> = {}

export function Library({ kind }: { kind: 'movie' | 'show' }) {
  const { plex, stremio, filter } = useApp()
  const [lists, setLists] = useState<Record<string, MediaItem[]>>(() => ({
    plex: cache[`plex|${kind}`] ?? [],
    stremio: cache[`stremio|${kind}`] ?? []
  }))
  const [loading, setLoading] = useState(true)
  const [text, setText] = useState('')

  useEffect(() => {
    let alive = true
    const load = async (key: 'plex' | 'stremio', fn?: () => Promise<MediaItem[]>) => {
      if (!fn) return
      const items = await fn().catch(() => [])
      cache[`${key}|${kind}`] = items
      if (alive) setLists(l => ({ ...l, [key]: items }))
    }
    Promise.all([load('plex', plex && (() => plex.all(kind))), load('stremio', stremio && (() => stremio.all(kind)))]).finally(
      () => alive && setLoading(false)
    )
    return () => {
      alive = false
    }
  }, [plex, stremio, kind])

  const words = text.toLowerCase().split(' ').filter(Boolean)
  const items = uniqueTitles(
    [...(filter !== 'stremio' ? lists.plex : []), ...(filter !== 'plex' ? lists.stremio : [])]
  )
    .filter(i => words.every(w => i.title.toLowerCase().includes(w)))
    .sort((a, b) => a.title.localeCompare(b.title))

  return (
    <div>
      <div className="top">
        <h1 className="h1">
          {kind === 'movie' ? 'Movies' : 'Shows'}
          {items.length > 0 && <span className="count">{items.length}</span>}
        </h1>
        <SourceSwitcher />
      </div>
      <div className="search-box">
        <input value={text} onChange={e => setText(e.target.value)} placeholder={`Filter ${kind === 'movie' ? 'movies' : 'shows'}`} />
      </div>
      {loading && !items.length && <Spinner />}
      <div className="grid">
        {items.map(i => (
          <PosterCard key={i.source + i.key} item={i} />
        ))}
      </div>
    </div>
  )
}
