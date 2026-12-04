import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { useApp } from '../state'
import * as Plex from '../lib/plex'
import * as Stremio from '../lib/stremio'
import * as Abs from '../lib/abs'
import { getPref, setPref } from '../lib/store'

function QR({ text }: { text: string }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: 480 }).then(setSrc).catch(() => {})
  }, [text])
  return src ? <img src={src} alt="QR code to sign in on your phone" /> : null
}

/** Turn Plex libraries on or off: hidden ones leave Home, Movies, Shows and Search. */
function PlexLibraries() {
  const { accounts, setAccounts, plex } = useApp()
  const [libs, setLibs] = useState<{ server: string; serverName: string; key: string; title: string }[]>()
  const [error, setError] = useState<string>()
  const servers = accounts.plex?.servers ?? []

  useEffect(() => {
    if (!plex) return
    let live = true
    Promise.all(servers.map(async s => {
      try {
        return (await plex.allLibraries(s)).map((l: { key: string; title: string }) => ({ server: s.id, serverName: s.name, key: l.key, title: l.title }))
      } catch {
        return []
      }
    })).then(all => live && setLibs(all.flat())).catch(e => live && setError(e.message))
    return () => { live = false }
    // Load once per sign-in, not every time a library is switched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts.plex?.accountToken])

  if (error) return <p className="note error" style={{ margin: '14px 0 0' }}>{error}</p>
  if (!libs) return <p className="note" style={{ margin: '14px 0 0' }}>Loading libraries…</p>
  if (!libs.length) return null

  const hidden = accounts.plex?.hiddenLibraries ?? []
  const toggle = (id: string) => {
    const next = hidden.includes(id) ? hidden.filter(h => h !== id) : [...hidden, id]
    setAccounts({ ...accounts, plex: { ...accounts.plex!, hiddenLibraries: next } })
  }
  const many = new Set(libs.map(l => l.server)).size > 1

  return (
    <div style={{ marginTop: 18 }}>
      <p className="note" style={{ margin: '0 0 10px' }}>Libraries to show (tap to turn on or off):</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {libs.map(l => {
          const id = `${l.server}/${l.key}`
          const on = !hidden.includes(id)
          return (
            <button key={id} className={'btn small' + (on ? ' primary' : '')} onClick={() => toggle(id)} aria-pressed={on}>
              {on ? '✓ ' : ''}{l.title}{many ? ` · ${l.serverName}` : ''}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Plex: scan the code with your phone and sign in there, nothing to type in the car. */
function PlexSignIn() {
  const { accounts, setAccounts } = useApp()
  const [pin, setPin] = useState<Plex.PlexPin>()
  const [status, setStatus] = useState<string>()
  const alive = useRef(true)

  useEffect(() => () => {
    alive.current = false
  }, [])

  const start = async () => {
    setStatus(undefined)
    try {
      const p = await Plex.createPin()
      setPin(p)
      for (let i = 0; i < 300 && alive.current; i++) {
        await new Promise(r => setTimeout(r, 2000))
        const check = await Plex.checkPin(p.id).catch(() => null)
        if (check?.authToken) {
          setStatus('Signed in. Finding your servers…')
          const servers = await Plex.loadServers(check.authToken)
          if (!servers.length) throw new Error('No Plex servers with a secure address were found on this account.')
          setAccounts({ ...accounts, plex: { accountToken: check.authToken, servers } })
          setPin(undefined)
          setStatus(`Connected to ${servers.map(s => s.name).join(', ')}.`)
          return
        }
      }
      setPin(undefined)
      setStatus('The code expired. Try again.')
    } catch (e: any) {
      setPin(undefined)
      setStatus(e.message)
    }
  }

  if (accounts.plex) {
    return (
      <div className="card-box">
        <h3>Plex</h3>
        <p className="note" style={{ margin: '0 0 14px' }}>Connected: {accounts.plex.servers.map(s => s.name).join(', ')}</p>
        <button className="btn small" onClick={async () => {
          const servers = await Plex.loadServers(accounts.plex!.accountToken).catch(() => accounts.plex!.servers)
          setAccounts({ ...accounts, plex: { ...accounts.plex!, servers } })
        }}>Refresh servers</button>{' '}
        <button className="btn small" onClick={() => { const { plex, ...rest } = accounts; setAccounts(rest) }}>Disconnect</button>
        <PlexLibraries />
      </div>
    )
  }

  return (
    <div className="card-box">
      <h3>Plex</h3>
      {pin ? (
        <div className="qr">
          <QR text={Plex.authURL(pin)} />
          <div>
            <p style={{ fontSize: 24, margin: '0 0 10px' }}>Scan with your phone and sign in to Plex.</p>
            <p className="note" style={{ margin: 0 }}>This screen connects by itself once you've signed in.</p>
          </div>
        </div>
      ) : (
        <>
          <p className="note" style={{ margin: '0 0 14px' }}>Sign in with your phone: no typing in the car.</p>
          <button className="btn primary" onClick={start}>Sign in to Plex</button>
        </>
      )}
      {status && <p className="note" style={{ margin: '14px 0 0' }}>{status}</p>}
    </div>
  )
}

function StremioSignIn() {
  const { accounts, setAccounts } = useApp()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [rd, setRd] = useState(accounts.stremio?.realDebridToken ?? '')
  const [helper, setHelper] = useState<string>(getPref('rdHelper', ''))
  const [status, setStatus] = useState<string>()
  const [busy, setBusy] = useState(false)

  if (accounts.stremio) {
    return (
      <div className="card-box">
        <h3>Stremio</h3>
        <p className="note" style={{ margin: 0 }}>Signed in as {accounts.stremio.email}. Your add-ons, library and Continue Watching come from your account.</p>
        <label className="field">
          <span>Real-Debrid API token (optional). Torrentio links with Real-Debrid already work without it.</span>
          <input value={rd} onChange={e => setRd(e.target.value)} placeholder="From real-debrid.com/apitoken" />
        </label>
        <label className="field">
          <span>Real-Debrid helper address (needed in the car's browser; see the README to set one up free)</span>
          <input value={helper} onChange={e => setHelper(e.target.value)} placeholder="https://couchtater-rd.yourname.workers.dev" />
        </label>
        <button className="btn small" onClick={() => { setAccounts({ ...accounts, stremio: { ...accounts.stremio!, realDebridToken: rd.trim() || undefined } }); setPref('rdHelper', helper.trim()); setStatus('Saved.') }}>Save</button>{' '}
        <button className="btn small" onClick={() => { const { stremio, ...rest } = accounts; setAccounts(rest) }}>Sign out</button>
        {status && <p className="note" style={{ margin: '12px 0 0' }}>{status}</p>}
      </div>
    )
  }

  return (
    <div className="card-box">
      <h3>Stremio</h3>
      <form onSubmit={async e => {
        e.preventDefault()
        setBusy(true)
        setStatus(undefined)
        try {
          setAccounts({ ...accounts, stremio: await Stremio.login(email.trim(), password) })
        } catch (err: any) {
          setStatus(err.message)
        } finally {
          setBusy(false)
        }
      }}>
        <label className="field"><span>Email</span><input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="field"><span>Password</span><input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <button className="btn primary" disabled={busy || !email || !password}>{busy ? 'Signing in…' : 'Sign in to Stremio'}</button>
      </form>
      {status && <p className="note error" style={{ margin: '12px 0 0' }}>{status}</p>}
    </div>
  )
}

function AbsSignIn() {
  const { accounts, setAccounts } = useApp()
  const [server, setServer] = useState('')
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState<string>()
  const [busy, setBusy] = useState(false)

  if (accounts.abs) {
    return (
      <div className="card-box">
        <h3>Audiobookshelf</h3>
        <p className="note" style={{ margin: '0 0 14px' }}>{accounts.abs.username} on {accounts.abs.server}</p>
        <button className="btn small" onClick={() => { const { abs, ...rest } = accounts; setAccounts(rest) }}>Sign out</button>
      </div>
    )
  }

  return (
    <div className="card-box">
      <h3>Audiobookshelf</h3>
      <form onSubmit={async e => {
        e.preventDefault()
        setBusy(true)
        setStatus(undefined)
        try {
          setAccounts({ ...accounts, abs: await Abs.login(server, user.trim(), password) })
        } catch (err: any) {
          setStatus(err.message)
        } finally {
          setBusy(false)
        }
      }}>
        <label className="field"><span>Server address (https)</span><input value={server} onChange={e => setServer(e.target.value)} placeholder="https://books.example.com" /></label>
        <label className="field"><span>Username</span><input autoComplete="username" value={user} onChange={e => setUser(e.target.value)} /></label>
        <label className="field"><span>Password</span><input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <button className="btn primary" disabled={busy || !server || !user}>{busy ? 'Connecting…' : 'Connect Audiobookshelf'}</button>
      </form>
      {status && <p className="note error" style={{ margin: '12px 0 0' }}>{status}</p>}
    </div>
  )
}

export function Settings() {
  return (
    <div>
      <div className="top"><h1 className="h1">Settings</h1></div>
      <div className="form">
        <PlexSignIn />
        <StremioSignIn />
        <AbsSignIn />
        <div className="card-box">
          <h3>In the car</h3>
          <p className="note" style={{ margin: 0 }}>
            Video is for passengers and plays while the car is parked; Tesla pauses video in its browser in Drive.
            Audiobooks and podcasts keep playing while you drive, and the steering-wheel buttons skip 30 seconds.
            Sign-ins stay in this car's browser only. Tap the star in the address bar to save Couch Tater as a favorite.
          </p>
        </div>
      </div>
    </div>
  )
}
