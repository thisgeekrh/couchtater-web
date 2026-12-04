import { useEffect, useRef, useState } from 'react'
import { useApp } from '../state'
import { clock } from '../lib/types'
import { getPref, setPref } from '../lib/store'
import { Icon } from './parts'

/**
 * Audiobooks and podcasts. Plays across all of a book's files as one, keeps going while
 * you drive, works with the steering-wheel buttons, and saves your place in Audiobookshelf.
 */
export function AudioPlayer() {
  const { audio, abs } = useApp()
  const s = audio.session
  const el = useRef<HTMLAudioElement>(null)
  const [track, setTrack] = useState(0)
  const [now, setNow] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [open, setOpen] = useState(false)
  const [rate, setRate] = useState<number>(() => getPref('audio.rate', 1))
  const listened = useRef(0)
  const lastTick = useRef(0)
  const lastSync = useRef(0)
  const pendingSeek = useRef<number>()

  const position = () => (s ? (s.tracks[track]?.startOffset ?? 0) + (el.current?.currentTime ?? 0) : 0)

  const seek = (t: number, autoplay = true) => {
    if (!s) return
    const target = Math.max(0, Math.min(s.duration - 1, t))
    const i = Math.max(0, s.tracks.findIndex(tr => target >= tr.startOffset && target < tr.startOffset + tr.duration))
    if (i !== track || !el.current?.src) {
      pendingSeek.current = target - s.tracks[i].startOffset
      setTrack(i)
      if (el.current) {
        el.current.src = s.tracks[i].url
        if (autoplay) el.current.play().catch(() => {})
      }
    } else if (el.current) {
      el.current.currentTime = target - s.tracks[i].startOffset
    }
    setNow(target)
  }

  // A new book: load it at the saved place.
  useEffect(() => {
    if (!s || !s.tracks.length) return
    listened.current = 0
    seek(s.startTime, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.id])

  useEffect(() => {
    audio.register({
      stop: () => {
        if (s && abs) abs.close(s, position(), listened.current)
        el.current?.pause()
        audio.setSession(undefined)
        setOpen(false)
      }
    })
  })

  useEffect(() => {
    if (el.current) el.current.playbackRate = rate
    setPref('audio.rate', rate)
  }, [rate, track])

  // Steering-wheel and on-screen media controls.
  useEffect(() => {
    if (!s || !('mediaSession' in navigator)) return
    navigator.mediaSession.metadata = new MediaMetadata({
      title: chapterAt(now)?.title ?? s.title,
      artist: s.author ?? '',
      album: s.title,
      artwork: s.cover ? [{ src: s.cover, sizes: '500x500', type: 'image/jpeg' }] : []
    })
    navigator.mediaSession.setActionHandler('play', () => el.current?.play())
    navigator.mediaSession.setActionHandler('pause', () => el.current?.pause())
    navigator.mediaSession.setActionHandler('seekbackward', () => seek(position() - 30))
    navigator.mediaSession.setActionHandler('seekforward', () => seek(position() + 30))
    navigator.mediaSession.setActionHandler('previoustrack', () => seek(position() - 30))
    navigator.mediaSession.setActionHandler('nexttrack', () => seek(position() + 30))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.id, Math.floor(now / 60)])

  const chapterAt = (t: number) => s?.chapters.find(c => t >= c.start && t < c.end)

  if (!s) {
    return (
      <>
        <audio ref={el} />
        {audio.error && <div className="mini"><span className="error">{audio.error}</span></div>}
      </>
    )
  }

  const chapter = chapterAt(now)
  const toggle = () => (el.current?.paused ? el.current.play().catch(() => {}) : el.current?.pause())

  return (
    <>
      <audio
        ref={el}
        onLoadedMetadata={() => {
          if (pendingSeek.current != null && el.current) {
            el.current.currentTime = pendingSeek.current
            pendingSeek.current = undefined
          }
          if (el.current) el.current.playbackRate = rate
        }}
        onPlay={() => { setPlaying(true); lastTick.current = Date.now() }}
        onPause={() => {
          setPlaying(false)
          if (abs) abs.sync(s, position(), listened.current)
        }}
        onTimeUpdate={() => {
          const t = position()
          setNow(t)
          const n = Date.now()
          if (lastTick.current) listened.current += Math.min(5, (n - lastTick.current) / 1000)
          lastTick.current = n
          if (n - lastSync.current > 30000 && abs) {
            lastSync.current = n
            abs.sync(s, t, listened.current)
            listened.current = 0
          }
        }}
        onEnded={() => {
          if (track + 1 < s.tracks.length) seek(s.tracks[track + 1].startOffset, true)
          else audio.stop()
        }}
      />

      <div className="mini" onClick={() => setOpen(true)}>
        {s.cover && <img src={s.cover} alt="" />}
        <div className="t">
          <b>{chapter?.title ?? s.title}</b>
          <span>{s.title} · {clock(now)} / {clock(s.duration)}</span>
        </div>
        <button className="round" onClick={e => { e.stopPropagation(); seek(now - 30) }} aria-label="Back 30 seconds"><Icon name="rewind" filled /></button>
        <button className="round" style={{ background: 'var(--mustard)', color: 'var(--walnut)' }} onClick={e => { e.stopPropagation(); toggle() }} aria-label={playing ? 'Pause' : 'Play'}>
          <Icon name={playing ? 'pause' : 'play'} filled />
        </button>
        <button className="round" onClick={e => { e.stopPropagation(); seek(now + 30) }} aria-label="Forward 30 seconds"><Icon name="forward" filled /></button>
        <button className="round" onClick={e => { e.stopPropagation(); audio.stop() }} aria-label="Stop"><Icon name="close" /></button>
      </div>

      {open && (
        <div className="sheet" onClick={() => setOpen(false)}>
          <div className="panel" onClick={e => e.stopPropagation()} style={{ textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="round" onClick={() => setOpen(false)} aria-label="Close"><Icon name="close" /></button>
            </div>
            {s.cover && <img src={s.cover} alt="" style={{ width: 300, height: 300, objectFit: 'cover', borderRadius: 16, margin: '0 auto 20px' }} />}
            <h2>{chapter?.title ?? s.title}</h2>
            <p className="note" style={{ margin: '0 0 20px' }}>{[s.title, s.author].filter(Boolean).join(' · ')}</p>
            <input className="scrub" type="range" min={chapter?.start ?? 0} max={chapter?.end ?? s.duration} step={1} value={now} onChange={e => seek(Number(e.target.value))} />
            <div className="times">
              <span>{clock(now - (chapter?.start ?? 0))}</span>
              <span>{clock(s.duration - now)} left in book</span>
              <span>-{clock((chapter?.end ?? s.duration) - now)}</span>
            </div>
            <div className="mid" style={{ display: 'flex', justifyContent: 'center', gap: 40, margin: '26px 0' }}>
              <button className="round" onClick={() => chapter && seek(now - chapter.start > 3 ? chapter.start : Math.max(0, chapter.start - 1))} aria-label="Previous chapter"><Icon name="back" /></button>
              <button className="round" onClick={() => seek(now - 30)} aria-label="Back 30 seconds"><Icon name="rewind" filled /></button>
              <button className="round big" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}><Icon name={playing ? 'pause' : 'play'} filled /></button>
              <button className="round" onClick={() => seek(now + 30)} aria-label="Forward 30 seconds"><Icon name="forward" filled /></button>
              <button className="round" onClick={() => chapter && seek(chapter.end + 0.5)} aria-label="Next chapter"><span style={{ transform: 'scaleX(-1)', display: 'flex' }}><Icon name="back" /></span></button>
            </div>
            <div className="chips">
              {[1, 1.25, 1.5, 1.75, 2].map(r => (
                <button key={r} className={rate === r ? 'on' : ''} onClick={() => setRate(r)}>{r}×</button>
              ))}
            </div>
            {s.chapters.length > 0 && (
              <div style={{ textAlign: 'left', marginTop: 26 }}>
                <h3 style={{ fontFamily: 'Fraunces', fontSize: 26 }}>Chapters</h3>
                {s.chapters.map((c, i) => (
                  <button key={i} className="stream" onClick={() => seek(c.start)} style={chapter === c ? { outline: '2px solid var(--mustard)' } : undefined}>
                    <span style={{ flex: 1 }}>{c.title}</span>
                    <span className="note" style={{ margin: 0 }}>{clock(c.end - c.start)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
