import { useApp } from '../state'
import type { MediaItem, Row } from '../lib/types'
import { timeLeft } from '../lib/types'

const paths: Record<string, string> = {
  sofa: 'M4 11V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2zM5 18v2M19 18v2',
  film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4',
  tv: 'M3 5h18v12H3zM8 21h8M12 17v4',
  books: 'M4 4h4v16H4zM10 4h4v16h-4zM16 5l3.5-1 3 15.5-3.5 1z',
  search: 'M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15zM16 16l5 5',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h4v16H7zM14 4h4v16h-4z',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  rewind: 'M11 6l-7 6 7 6zM20 6l-7 6 7 6z',
  forward: 'M13 6l7 6-7 6zM4 6l7 6-7 6z',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  headphones: 'M3 18v-6a9 9 0 0 1 18 0v6M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z'
}

export function Icon({ name, filled }: { name: keyof typeof paths | string; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={filled ? 0 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={paths[name]} />
    </svg>
  )
}

export function Spinner() {
  return <div className="spinner" role="status" aria-label="Loading" />
}

function Art({ src, title }: { src?: string; title: string }) {
  return src ? <img src={src} alt="" loading="lazy" /> : <div className="placeholder">{title}</div>
}

function progressOf(i: MediaItem) {
  return i.position && i.duration ? Math.min(1, i.position / i.duration) : 0
}

export function PosterCard({ item }: { item: MediaItem }) {
  const { push } = useApp()
  const p = progressOf(item)
  return (
    <button className="card poster" onClick={() => push({ name: 'detail', item })}>
      <div className="art">
        <Art src={item.poster} title={item.title} />
        {p > 0 && <div className="bar"><i style={{ width: `${p * 100}%` }} /></div>}
      </div>
      <div className="name">{item.title}</div>
      <div className="sub">{[item.year, item.source === 'plex' ? 'Plex' : 'Stremio'].filter(Boolean).join(' · ')}</div>
    </button>
  )
}

/** Continue-watching card: tap plays straight away. */
export function ResumeCard({ item }: { item: MediaItem }) {
  const { play } = useApp()
  const p = progressOf(item)
  const code = item.kind === 'episode' && item.season != null ? `S${item.season} · E${item.episode} · ` : ''
  return (
    <button className="card wide" onClick={() => play(item)}>
      <div className="art">
        <Art src={item.thumb ?? item.backdrop ?? item.poster} title={item.showTitle ?? item.title} />
        {p > 0 && <div className="bar"><i style={{ width: `${p * 100}%` }} /></div>}
      </div>
      <div className="name">{item.showTitle ?? item.title}</div>
      <div className="sub">
        {code}
        {item.kind === 'episode' ? item.title : item.position && item.duration ? timeLeft(item.duration - item.position) : ''}
      </div>
    </button>
  )
}

export function MediaRow({ row }: { row: Row }) {
  return (
    <div className="section">
      <h3>
        {row.title}
        {row.subtitle && <small>{row.subtitle}</small>}
      </h3>
      <div className="row">
        {row.items.map(i => (
          <PosterCard key={i.source + i.key} item={i} />
        ))}
      </div>
    </div>
  )
}

export function SourceSwitcher() {
  const { accounts, filter, setFilter } = useApp()
  const options: { id: 'all' | 'plex' | 'stremio'; label: string }[] = [{ id: 'all', label: 'All' }]
  if (accounts.plex) options.push({ id: 'plex', label: 'Plex' })
  if (accounts.stremio) options.push({ id: 'stremio', label: 'Stremio' })
  if (options.length < 3) return null
  return (
    <div className="chips">
      {options.map(o => (
        <button key={o.id} className={filter === o.id ? 'on' : ''} onClick={() => setFilter(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function BackButton() {
  const { pop } = useApp()
  return (
    <button className="back" onClick={pop} aria-label="Back">
      <Icon name="back" />
    </button>
  )
}
