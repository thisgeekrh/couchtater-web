/** Sign-ins and settings, kept in this browser only (the car's browser storage). */

export interface PlexServerInfo {
  id: string
  name: string
  accessToken: string
  connections: { uri: string; local: boolean; relay: boolean }[]
}

export interface PlexAccount {
  accountToken: string
  servers: PlexServerInfo[]
  hiddenLibraries?: string[]
}

export interface StremioAccount {
  authKey: string
  email: string
  realDebridToken?: string
}

export interface AbsAccount {
  server: string
  token: string
  /** Lets the app get a new token when the short-lived one runs out (Audiobookshelf 2.26+). */
  refreshToken?: string
  username: string
}

export interface Accounts {
  plex?: PlexAccount
  stremio?: StremioAccount
  abs?: AbsAccount
}

const KEY = 'couchtater.accounts.v1'

export function loadAccounts(): Accounts {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}')
  } catch {
    return {}
  }
}

export function saveAccounts(a: Accounts) {
  try {
    localStorage.setItem(KEY, JSON.stringify(a))
  } catch {
    /* storage full or blocked: the session still works until the page closes */
  }
}

/** A stable ID for this browser, sent to Plex and Audiobookshelf. */
export function deviceId(): string {
  try {
    let id = localStorage.getItem('couchtater.device')
    if (!id) {
      id = 'ct-web-' + crypto.getRandomValues(new Uint32Array(2)).join('')
      localStorage.setItem('couchtater.device', id)
    }
    return id
  } catch {
    return 'ct-web-session'
  }
}

export function getPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem('couchtater.pref.' + key)
    return raw == null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function setPref(key: string, value: unknown) {
  try {
    localStorage.setItem('couchtater.pref.' + key, JSON.stringify(value))
  } catch {
    /* ignore */
  }
}
