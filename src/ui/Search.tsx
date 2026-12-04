import { useEffect, useState } from 'react'
import { useApp } from '../state'
import { roundRobin, uniqueTitles, type MediaItem } from '../lib/types'
import type { Book } from '../lib/abs'
import { Icon, PosterCard, Spinner } from './parts'
import { BookCard } from './Books'

type Scope = 'all' | 'movies' | 'shows' | 'books'

export function Search() {
  const { plex, stremio, abs } = useApp()
  const [text, setText] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [videos, setVideos] = useState<MediaItem[]>([])
  const [books, setBooks] = useState<Book[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const q = text.trim()
    if (q.length < 2) {
      setVideos([])
      setBooks([])
      return
    }
    let alive = true
    const t = setTimeout(async () => {
      setBusy(true)
      const [p, s, b] = await Promise.all([
        plex?.search(q).catch(() => []) ?? [],
        stremio?.search(q).catch(() => []) ?? [],
        abs?.search(q).catch(() => []) ?? []
      ])
      if (!alive) return
      setVideos(uniqueTitles(roundRobin([p, s])))
      setBooks(b)
      setBusy(false)
    }, 400)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [text, plex, stremio, abs])

  const shownVideos = scope === 'books' ? [] : videos.filter(v => scope === 'all' || (scope === 'movies' ? v.kind === 'movie' : v.kind !== 'movie'))
  const shownBooks = scope === 'all' || scope === 'books' ? books : []
  const scopes: Scope[] = abs ? ['all', 'movies', 'shows', 'books'] : ['all', 'movies', 'shows']

  return (
    <div>
      <div className="top">
        <h1 className="h1">Search</h1>
        <div className="chips">
          {scopes.map(s => (
            <button key={s} className={scope === s ? 'on' : ''} onClick={() => setScope(s)}>
              {s[0].toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div className="search-box">
        <Icon name="search" />
        <input autoFocus value={text} onChange={e => setText(e.target.value)} placeholder="Movies, shows, books" />
      </div>
      {busy && !shownVideos.length && !shownBooks.length && <Spinner />}
      {!busy && text.trim().length >= 2 && !shownVideos.length && !shownBooks.length && <p className="note">Nothing matched “{text}”.</p>}
      {shownVideos.length > 0 && (
        <div className="section">
          {shownBooks.length > 0 && <h3>Movies &amp; shows</h3>}
          <div className="grid">
            {shownVideos.map(i => (
              <PosterCard key={i.source + i.key} item={i} />
            ))}
          </div>
        </div>
      )}
      {shownBooks.length > 0 && (
        <div className="section">
          {shownVideos.length > 0 && <h3>Books</h3>}
          <div className="grid books">
            {shownBooks.map(b => (
              <BookCard key={b.id} book={b} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
