import { useEffect, useState } from 'react'
import { useApp } from '../state'
import { roundRobin, uniqueTitles, type MediaItem, type Row } from '../lib/types'
import { Icon, MediaRow, ResumeCard, SourceSwitcher, Spinner } from './parts'

interface Part { resume: MediaItem[]; rows: Row[]; errors?: string[] }

// Kept between visits, so switching tabs or sources shows straight away.
const cache: Partial<Record<'plex' | 'stremio', { part: Part; at: number }>> = {}

export function Home() {
  const { plex, stremio, abs, filter, push, play, goTab } = useApp()
  const [parts, setParts] = useState<Partial<Record<'plex' | 'stremio', Part>>>(() => ({
    plex: cache.plex?.part,
    stremio: cache.stremio?.part
  }))
  const [loading, setLoading] = useState(false)
  const [hero, setHero] = useState(0)

  useEffect(() => {
    let alive = true
    const load = async (key: 'plex' | 'stremio', fn: () => Promise<Part>) => {
      if (cache[key] && Date.now() - cache[key]!.at < 5 * 60 * 1000) return
      try {
        const part = await fn()
        cache[key] = { part, at: Date.now() }
        if (alive) setParts(p => ({ ...p, [key]: part }))
      } catch (e: any) {
        if (alive) setParts(p => ({ ...p, [key]: { resume: [], rows: [], errors: [e.message] } }))
      }
    }
    setLoading(true)
    Promise.all([plex && load('plex', () => plex.home()), stremio && load('stremio', () => stremio.home())]).finally(
      () => alive && setLoading(false)
    )
    return () => {
      alive = false
    }
  }, [plex, stremio])

  const active = (['plex', 'stremio'] as const).filter(k => (filter === 'all' || filter === k) && parts[k])
  const resume = uniqueTitles(roundRobin(active.map(k => parts[k]!.resume)))
  const rows = active.flatMap(k => parts[k]!.rows)
  const heroes = roundRobin(rows.map(r => r.items.filter(i => i.backdrop).slice(0, 2))).slice(0, 6)
  const errors = active.flatMap(k => parts[k]!.errors ?? [])

  useEffect(() => {
    if (heroes.length < 2) return
    const t = setInterval(() => setHero(h => (h + 1) % heroes.length), 9000)
    return () => clearInterval(t)
  }, [heroes.length])

  if (!plex && !stremio) {
    return (
      <div style={{ padding: '80px 40px', textAlign: 'center' }}>
        <img src="/couchtater-web/logo.png" alt="" style={{ width: 160, margin: '0 auto 20px' }} />
        <h1 className="h1">Couch Tater</h1>
        <p className="note">Connect Plex or Stremio and your movies and shows land right here.{abs ? '' : ' Audiobookshelf brings your books.'}</p>
        <button className="btn primary" onClick={() => goTab('settings')}>Add a source</button>
      </div>
    )
  }

  const h = heroes[hero % Math.max(1, heroes.length)]
  return (
    <div>
      {h ? (
        <div className="hero">
          <img src={h.backdrop} alt="" />
          <div className="top">
            <span className="wordmark">Couch Tater</span>
            <SourceSwitcher />
          </div>
          <div className="info">
            <div className="eyebrow">New on {h.source === 'plex' ? 'Plex' : 'Stremio'}</div>
            <h2>{h.title}</h2>
            <div className="meta">{[h.year, h.genres?.[0], h.rating].filter(Boolean).join(' · ')}</div>
            <div className="actions">
              <button className="btn primary" onClick={() => (h.kind === 'movie' ? play(h) : push({ name: 'detail', item: h }))}>
                <Icon name="play" filled /> {h.kind === 'movie' ? (h.position ? 'Resume' : 'Play') : 'Episodes'}
              </button>
              <button className="btn" onClick={() => push({ name: 'detail', item: h })}>Details</button>
            </div>
            <div className="dots">
              {heroes.map((_, i) => (
                <span key={i} className={i === hero % heroes.length ? 'on' : ''} onClick={() => setHero(i)} />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="top">
          <span className="wordmark">Couch Tater</span>
          <SourceSwitcher />
        </div>
      )}

      {loading && !rows.length && <Spinner />}
      {errors.map(e => (
        <p key={e} className="note error">{e}</p>
      ))}

      {resume.length > 0 && (
        <div className="section">
          <h3>Continue watching</h3>
          <div className="row">
            {resume.map(i => (
              <ResumeCard key={i.source + i.key} item={i} />
            ))}
          </div>
        </div>
      )}
      {rows.map(r => (
        <MediaRow key={r.id} row={r} />
      ))}
      <p className="note">Video plays when the car is parked. Audiobooks and podcasts keep playing while you drive.</p>
    </div>
  )
}
