import { useEffect, useRef, useState } from 'react'
import Hls from 'hls.js'
import { useApp, type PlayRequest } from '../state'
import { clock } from '../lib/types'
import { Icon } from './parts'

/**
 * Full-screen video player. Plex and Real-Debrid send HLS (H.264 + AAC), played with hls.js;
 * anything else goes straight to the browser's own player.
 * Tesla pauses video in its browser while the car is in Drive; this player leaves that alone.
 */
export function VideoPlayer({ request }: { request: PlayRequest }) {
  const { setPlaying, plex, stremio, audio } = useApp()
  const video = useRef<HTMLVideoElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(request.item.duration ?? 0)
  const [paused, setPaused] = useState(true)
  const [controls, setControls] = useState(true)
  const [buffering, setBuffering] = useState(true)
  const [error, setError] = useState<string>()
  const hideTimer = useRef<number>()
  const lastReport = useRef(0)

  const report = (state: 'playing' | 'paused' | 'stopped') => {
    const v = video.current
    if (!v || !v.duration || !isFinite(v.duration)) return
    const pos = v.currentTime, dur = v.duration
    if (request.item.source === 'plex') plex?.report(request.item, state, pos, dur)
    else if (pos > 30) stremio?.saveProgress(request.item, pos, dur)
  }

  useEffect(() => {
    audio.stop() // one thing at a time: an audiobook pauses when a video starts
    const v = video.current!
    let hls: Hls | undefined
    const seekToStart = () => {
      if (request.startAt > 5 && v.duration && request.startAt < v.duration - 30) v.currentTime = request.startAt
    }
    if (request.hls && Hls.isSupported()) {
      hls = new Hls({
        maxBufferLength: 40,
        enableWorker: true,
        // Plex needs a few seconds to start converting, so be patient before calling it failed.
        manifestLoadingMaxRetry: 6, manifestLoadingRetryDelay: 1500, manifestLoadingTimeOut: 30000,
        levelLoadingMaxRetry: 8, levelLoadingRetryDelay: 1500, levelLoadingTimeOut: 30000,
        fragLoadingMaxRetry: 8, fragLoadingRetryDelay: 1500, fragLoadingTimeOut: 60000
      })
      hls.loadSource(request.url)
      hls.attachMedia(v)
      hls.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => setPaused(true)))
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls!.recoverMediaError()
        else if (request.fallback && !v.dataset.fellBack) {
          // The converted stream was blocked: play Real-Debrid's plain file instead.
          v.dataset.fellBack = '1'
          hls!.destroy()
          v.src = request.fallback
          v.play().catch(() => setPaused(true))
        } else {
          const status = (data.response as any)?.code
          const what = data.details?.replace(/([A-Z])/g, ' $1').trim().toLowerCase()
          setError(`The stream stopped (${what}${status ? `, ${status}` : ''}). Check the connection and try again.`)
        }
      })
    } else {
      v.src = request.url
      v.play().catch(() => setPaused(true))
    }
    v.addEventListener('loadedmetadata', seekToStart, { once: true })
    // Torrentio answers a failed Real-Debrid lookup with a short clip instead of the movie.
    // Catch that and say what happened instead of playing a black screen.
    const checkLength = () => {
      const expected = request.item.duration ?? 0
      if (request.item.source === 'stremio' && isFinite(v.duration) && v.duration < 180 && (expected === 0 || expected > 600)) {
        v.pause()
        setError(`This link sent back a short error clip, not the ${request.item.kind === 'episode' ? 'episode' : 'movie'}. ${request.note ?? ''}`.trim())
      }
    }
    v.addEventListener('loadedmetadata', checkLength, { once: true })
    return () => {
      report('stopped')
      hls?.destroy()
      request.stop?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request])

  const poke = () => {
    setControls(true)
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => !video.current?.paused && setControls(false), 4000)
  }

  const toggle = () => {
    const v = video.current!
    v.paused ? v.play().catch(() => {}) : v.pause()
    poke()
  }

  const skip = (s: number) => {
    const v = video.current!
    v.currentTime = Math.max(0, Math.min((v.duration || 0) - 1, v.currentTime + s))
    poke()
  }

  const close = () => setPlaying(undefined)

  const fullscreen = () => {
    const el = box.current as any
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else (el?.requestFullscreen ?? el?.webkitRequestFullscreen)?.call(el)?.catch?.(() => {})
  }

  const title = request.item.kind === 'episode'
    ? `${request.item.showTitle ?? ''} · S${request.item.season} E${request.item.episode} · ${request.item.title}`
    : request.item.title

  return (
    <div className="player" ref={box} onClick={poke}>
      <video
        ref={video}
        playsInline
        onTimeUpdate={e => {
          const v = e.currentTarget
          setTime(v.currentTime)
          if (Date.now() - lastReport.current > 15000) {
            lastReport.current = Date.now()
            report('playing')
          }
        }}
        onDurationChange={e => isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
        onPlay={() => { setPaused(false); poke() }}
        onPause={() => { setPaused(true); setControls(true); report('paused') }}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onCanPlay={() => setBuffering(false)}
        onEnded={e => {
          // Only go back on its own after a real watch, not after a few seconds of a broken file.
          if (e.currentTarget.duration > 300) close()
          else setError(error ?? "That ended almost straight away, so the file didn't play. Try another stream.")
        }}
        onError={() =>
          setError(
            request.item.source === 'stremio'
              ? "The car's browser can't play this file. Pick a stream marked “Plays in the car”."
              : "This video couldn't play. Try again in a moment."
          )
        }
      />
      <div className={'controls' + (controls ? '' : ' hide')}>
        <div className="bar-top">
          <button className="round" onClick={e => { e.stopPropagation(); close() }} aria-label="Close">
            <Icon name="close" />
          </button>
          <div className="title">{title}</div>
          <button className="round" onClick={e => { e.stopPropagation(); fullscreen() }} aria-label="Full screen">
            <Icon name="expand" />
          </button>
        </div>
        <div className="mid">
          <button className="round" onClick={e => { e.stopPropagation(); skip(-10) }} aria-label="Back 10 seconds">
            <Icon name="rewind" filled />
          </button>
          <button className="round big" onClick={e => { e.stopPropagation(); toggle() }} aria-label={paused ? 'Play' : 'Pause'}>
            <Icon name={paused ? 'play' : 'pause'} filled />
          </button>
          <button className="round" onClick={e => { e.stopPropagation(); skip(30) }} aria-label="Forward 30 seconds">
            <Icon name="forward" filled />
          </button>
        </div>
        <div className="bottom" onClick={e => e.stopPropagation()}>
          <input
            className="scrub"
            type="range"
            min={0}
            max={duration || 1}
            step={1}
            value={Math.min(time, duration || 0)}
            onChange={e => {
              if (video.current) video.current.currentTime = Number(e.target.value)
              poke()
            }}
            aria-label="Position"
          />
          <div className="times">
            <span>{clock(time)}</span>
            <span>{request.note ?? 'Video plays when parked, for passengers.'}</span>
            <span>-{clock(Math.max(0, duration - time))}</span>
          </div>
        </div>
      </div>
      {buffering && !error && <div className="spinner" style={{ position: 'absolute', left: '50%', top: '50%', margin: '-23px 0 0 -23px' }} />}
      {error && (
        <div className="message">
          <p style={{ fontSize: 24 }}>{error}</p>
          <button className="btn primary" onClick={close}>Close</button>
        </div>
      )}
    </div>
  )
}
