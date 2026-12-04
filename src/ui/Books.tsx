import { useEffect, useState } from 'react'
import { useApp } from '../state'
import type { Book, Chapter, Episode } from '../lib/abs'
import { clock, timeLeft } from '../lib/types'
import { BackButton, Icon, Spinner } from './parts'

export function BookCard({ book }: { book: Book }) {
  const { push } = useApp()
  return (
    <button className="card square" onClick={() => push({ name: 'book', id: book.id })}>
      <div className="art">
        {book.cover ? <img src={book.cover} alt="" loading="lazy" /> : <div className="placeholder">{book.title}</div>}
        {book.progress > 0 && !book.finished && <div className="bar"><i style={{ width: `${book.progress * 100}%` }} /></div>}
      </div>
      <div className="name">{book.title}</div>
      <div className="sub">{book.author}</div>
    </button>
  )
}

function BookRow({ title, books }: { title: string; books: Book[] }) {
  return (
    <div className="section">
      <h3>{title}</h3>
      <div className="row">
        {books.map(b => (
          <BookCard key={b.id} book={b} />
        ))}
      </div>
    </div>
  )
}

const cache: Record<string, Book[]> = {}

export function Books() {
  const { abs, goTab } = useApp()
  const [libraries, setLibraries] = useState<{ id: string; name: string; isPodcast: boolean }[]>([])
  const [library, setLibrary] = useState<string>()
  const [books, setBooks] = useState<Book[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  const [text, setText] = useState('')

  useEffect(() => {
    if (!abs) return
    abs
      .libraries()
      .then(l => {
        setLibraries(l)
        setLibrary(l.find(x => !x.isPodcast)?.id ?? l[0]?.id)
      })
      .catch(e => {
        setError(`Couldn't reach Audiobookshelf: ${e.message}`)
        setLoading(false)
      })
  }, [abs])

  useEffect(() => {
    if (!abs || !library) return
    let alive = true
    if (cache[library]) setBooks(cache[library])
    setLoading(true)
    abs
      .items(library)
      .then(b => {
        cache[library] = b
        if (alive) setBooks(b)
      })
      .catch(e => alive && setError(e.message))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [abs, library])

  if (!abs) {
    return (
      <div style={{ padding: '80px 40px', textAlign: 'center' }}>
        <h1 className="h1">Read to me, Tater</h1>
        <p className="note">Connect Audiobookshelf to listen to audiobooks and podcasts. They keep playing while you drive.</p>
        <button className="btn primary" onClick={() => goTab('settings')}>Connect Audiobookshelf</button>
      </div>
    )
  }

  const words = text.toLowerCase().split(' ').filter(Boolean)
  const matches = books.filter(b => {
    const t = [b.title, b.author, b.narrator, b.series].filter(Boolean).join(' ').toLowerCase()
    return words.every(w => t.includes(w))
  })
  const listening = books.filter(b => b.hasAudio && b.currentTime > 30 && !b.finished).sort((a, b) => b.progress - a.progress)
  const recent = books.filter(b => b.addedAt).sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0)).slice(0, 20)

  return (
    <div>
      <div className="top">
        <h1 className="h1">Books</h1>
        {libraries.length > 1 && (
          <div className="chips">
            {libraries.map(l => (
              <button key={l.id} className={l.id === library ? 'on' : ''} onClick={() => setLibrary(l.id)}>{l.name}</button>
            ))}
          </div>
        )}
      </div>
      <div className="search-box">
        <Icon name="search" />
        <input value={text} onChange={e => setText(e.target.value)} placeholder="Search titles, authors, series" />
      </div>
      {error && <p className="note error">{error}</p>}
      {loading && !books.length && <Spinner />}
      {!text && listening.length > 0 && <BookRow title="Continue listening" books={listening} />}
      {!text && recent.length > 0 && <BookRow title="Recently added" books={recent} />}
      {books.length > 0 && (
        <div className="section">
          <h3>{text ? `${matches.length} found` : 'All'}</h3>
          <div className="grid books">
            {matches.map(b => (
              <BookCard key={b.id} book={b} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function BookDetail({ id }: { id: string }) {
  const { abs, audio } = useApp()
  const [data, setData] = useState<{ book: Book; chapters: Chapter[]; episodes: Episode[] }>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    abs?.details(id).then(setData).catch(e => setError(e.message))
  }, [abs, id])

  if (!data) return (<div><BackButton />{error ? <p className="note error" style={{ paddingTop: 100 }}>{error}</p> : <Spinner />}</div>)
  const { book, chapters, episodes } = data
  const left = book.currentTime > 30 && !book.finished ? timeLeft(book.duration - book.currentTime) : undefined

  return (
    <div>
      <BackButton />
      <div style={{ display: 'flex', gap: 40, padding: '100px var(--edge) 20px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
        {book.cover && <img src={book.cover} alt="" style={{ width: 300, height: 300, objectFit: 'cover', borderRadius: 16 }} />}
        <div style={{ flex: 1, minWidth: 320 }}>
          <h1 className="h1">{book.title}</h1>
          <div className="meta">{[book.author, book.narrator && `Read by ${book.narrator}`, book.series].filter(Boolean).join(' · ')}</div>
          <div className="meta" style={{ marginTop: 6 }}>{book.duration ? clock(book.duration) : ''}</div>
          {book.hasAudio && !book.isPodcast && (
            <div className="actions">
              <button className="btn primary" onClick={() => audio.start(book.id)} disabled={audio.starting}>
                <Icon name="headphones" /> {left ? `Resume · ${left}` : 'Listen'}
              </button>
            </div>
          )}
        </div>
      </div>
      {book.description && <p className="overview" dangerouslySetInnerHTML={{ __html: sanitize(book.description) }} />}
      {episodes.length > 0 && (
        <div className="section">
          <h3>Episodes</h3>
          <div className="episodes">
            {episodes.map(e => (
              <button key={e.id} className="ep" onClick={() => audio.start(book.id, e.id)}>
                <div>
                  <div className="t">{e.title}</div>
                  <div className="d">{[e.published && new Date(e.published).toLocaleDateString(), e.duration && clock(e.duration)].filter(Boolean).join(' · ')}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
      {chapters.length > 0 && (
        <div className="section">
          <h3>Chapters</h3>
          <div className="episodes">
            {chapters.map((c, i) => (
              <div key={i} className="ep" style={{ justifyContent: 'space-between' }}>
                <span className="t" style={{ fontWeight: 600 }}>{c.title}</span>
                <span className="note" style={{ margin: 0 }}>{clock(c.end - c.start)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** Book descriptions come as HTML; keep only simple formatting. */
function sanitize(html: string) {
  return html
    .replace(/<(script|style|iframe|object|embed)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(?!\/?(p|br|b|i|em|strong|ul|ol|li)\b)[^>]*>/gi, '')
    .replace(/<(\/?)(p|br|b|i|em|strong|ul|ol|li)\b[^>]*>/gi, '<$1$2>')
}
