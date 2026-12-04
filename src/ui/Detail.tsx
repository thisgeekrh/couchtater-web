import { useEffect, useState } from 'react'
import { useApp } from '../state'
import { clock, timeLeft, type MediaItem } from '../lib/types'
import { BackButton, Icon, Spinner } from './parts'

interface Season {
  id: string
  title: string
  load: () => Promise<MediaItem[]>
}

export function Detail({ item }: { item: MediaItem }) {
  const { plex, stremio, play } = useApp()
  const [full, setFull] = useState(item)
  const [error, setError] = useState<string>()
  const [seasons, setSeasons] = useState<Season[]>([])
  const [season, setSeason] = useState<string>()
  const [episodes, setEpisodes] = useState<MediaItem[]>([])
  const [loadingEpisodes, setLoadingEpisodes] = useState(false)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const d = item.source === 'plex' ? await plex!.details(item) : await stremio!.details(item)
        if (alive) setFull(d)
      } catch (e: any) {
        if (alive) setError(`Couldn't load the full details (${e.message}). You can still play it.`)
      }
      if (item.kind !== 'show') return
      try {
        let list: Season[]
        if (item.source === 'plex') {
          const kids = await plex!.children(item)
          list = kids
            .filter(k => k.kind === 'season')
            .map(s => ({ id: s.key, title: s.title, load: () => plex!.children(s).then(e => e.filter(x => x.kind === 'episode')) }))
        } else {
          const ss = await stremio!.seasons(item)
          list = ss.map(s => ({ id: String(s.number), title: s.title, load: async () => s.episodes }))
        }
        if (!alive) return
        setSeasons(list)
        setSeason(list.find(s => s.title !== 'Specials')?.id ?? list[0]?.id)
      } catch (e: any) {
        if (alive) setError(e.message)
      }
    })()
    return () => {
      alive = false
    }
  }, [item, plex, stremio])

  useEffect(() => {
    const s = seasons.find(x => x.id === season)
    if (!s) return
    let alive = true
    setLoadingEpisodes(true)
    setEpisodes([])
    s.load()
      .then(e => alive && setEpisodes(e))
      .catch(() => {})
      .finally(() => alive && setLoadingEpisodes(false))
    return () => {
      alive = false
    }
  }, [season, seasons])

  const next = full.kind === 'show' ? episodes.find(e => !e.watched) ?? episodes[0] : full
  const label = next?.position ? `Resume ${next.kind === 'episode' ? `E${next.episode} ` : ''}· ${next.duration ? timeLeft(next.duration - next.position) : clock(next.position)}` : next?.kind === 'episode' ? `Play E${next.episode}` : 'Play'

  return (
    <div>
      <BackButton />
      <div className="detail-head">
        {(full.backdrop ?? full.poster) && <img src={full.backdrop ?? full.poster} alt="" />}
        <div className="info">
          <h1>{full.title}</h1>
          <div className="meta">
            {[full.year, full.genres?.slice(0, 2).join(', '), full.duration && full.kind === 'movie' ? clock(full.duration).replace(/:\d\d$/, '') : undefined]
              .filter(Boolean)
              .join(' · ')}
            {full.rating && <span className="badge">{full.rating}</span>}
          </div>
          <div className="actions">
            {next && (
              <button className="btn primary" onClick={() => play(next)}>
                <Icon name="play" filled /> {label}
              </button>
            )}
            {next?.position ? (
              <button className="btn" onClick={() => play(next, true)}>Start over</button>
            ) : null}
            <span className="note" style={{ margin: 0 }}>From {item.source === 'plex' ? 'Plex' : 'Stremio'}</span>
          </div>
        </div>
      </div>
      {full.overview && <p className="overview">{full.overview}</p>}
      {error && <p className="note">{error}</p>}

      {seasons.length > 0 && (
        <div className="section">
          <div className="row" style={{ paddingBottom: 6 }}>
            <div className="chips">
              {seasons.map(s => (
                <button key={s.id} className={s.id === season ? 'on' : ''} onClick={() => setSeason(s.id)}>
                  {s.title}
                </button>
              ))}
            </div>
          </div>
          {loadingEpisodes && <Spinner />}
          <div className="episodes">
            {episodes.map(e => (
              <button key={e.key} className="ep" onClick={() => play(e)}>
                <div className="art">
                  {e.thumb && <img src={e.thumb} alt="" loading="lazy" />}
                  {e.position && e.duration ? (
                    <div className="bar"><i style={{ width: `${(e.position / e.duration) * 100}%` }} /></div>
                  ) : null}
                </div>
                <div>
                  <div className="t">
                    {e.episode}. {e.title} {e.watched && <span className="tag">Watched</span>}
                  </div>
                  {e.overview && <div className="d">{e.overview}</div>}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
