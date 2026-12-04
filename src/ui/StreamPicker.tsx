import { useEffect, useState } from 'react'
import { useApp } from '../state'
import type { Stream } from '../lib/stremio'
import { Icon, Spinner } from './parts'

/** Stremio: every stream your add-ons found, the ones that will play best in the car first. */
export function StreamPicker({ item }: { item: import('../lib/types').MediaItem }) {
  const { stremio, setPickStream, setPlaying } = useApp()
  const [streams, setStreams] = useState<Stream[]>()
  const [asked, setAsked] = useState<{ addon: string; count: number; problem?: string }[]>([])
  const [busy, setBusy] = useState<number>()
  const [error, setError] = useState<string>()

  const load = () => {
    setStreams(undefined)
    stremio!
      .streams(item)
      .then(r => {
        setStreams(r.streams)
        setAsked(r.asked)
      })
      .catch(e => {
        setStreams([])
        setError(e.message)
      })
  }
  useEffect(load, [item])

  const start = async (s: Stream, index: number) => {
    setBusy(index)
    setError(undefined)
    try {
      const r = await stremio!.resolve(s)
      setPickStream(undefined)
      setPlaying({ item, url: r.url, hls: r.hls, startAt: item.position ?? 0, note: r.note, fallback: r.fallback })
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(undefined)
    }
  }

  const title = item.kind === 'episode' ? `${item.showTitle ?? ''} · S${item.season} E${item.episode}` : item.title

  return (
    <div className="sheet" onClick={() => setPickStream(undefined)}>
      <div className="panel" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <h2 style={{ flex: 1 }}>Pick a stream</h2>
          <button className="round" onClick={() => setPickStream(undefined)} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <p className="note" style={{ margin: '0 0 18px' }}>{title}</p>
        {error && <p className="error">{error}</p>}
        {!streams && (
          <>
            <Spinner />
            <p className="note" style={{ textAlign: 'center' }}>Asking your add-ons…</p>
          </>
        )}
        {streams && streams.length === 0 && (
          <div>
            <p>No streams found for this one.</p>
            {asked.map(a => (
              <p key={a.addon} className="note" style={{ margin: '4px 0' }}>
                {a.addon}: {a.problem ?? (a.count ? `${a.count} results` : 'no results')}
              </p>
            ))}
            <button className="btn" onClick={load}>Try again</button>
          </div>
        )}
        {streams?.map((s, i) => (
          <button key={i} className="stream" onClick={() => start(s, i)} disabled={busy != null}>
            <span className={'q' + (s.quality === '4K' ? ' k4' : '')}>{s.quality ?? 'SD'}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.title}</div>
              <div className="note" style={{ margin: '4px 0 0', fontSize: 16 }}>
                {[s.detail, s.size].filter(Boolean).join(' · ')}
              </div>
              <div className="tag">
                {s.realDebrid ? 'Plays in the car (Real-Debrid converts it)' : s.webFriendly ? 'Should play in the car' : 'May not play in the car'}
                {s.cached ? ' · Cached' : ''}
              </div>
            </span>
            {busy === i ? <div className="spinner" style={{ margin: 0, width: 30, height: 30 }} /> : <Icon name="play" filled />}
          </button>
        ))}
      </div>
    </div>
  )
}
