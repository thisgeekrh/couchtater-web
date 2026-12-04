export class HttpError extends Error {
  constructor(public status: number, message?: string) {
    super(message ?? `The server answered with an error (${status}).`)
  }
}

export async function fetchJSON<T = any>(url: string, init: RequestInit & { timeout?: number } = {}): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), init.timeout ?? 20000)
  try {
    const res = await fetch(url, { ...init, signal: controller.signal })
    if (!res.ok) throw new HttpError(res.status)
    const text = await res.text()
    return (text ? JSON.parse(text) : {}) as T
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('It took too long to answer.')
    if (e instanceof TypeError) {
      let host = 'the server'
      try { host = new URL(url).host } catch { /* keep generic */ }
      throw new Error(`Couldn't reach ${host}. Check the connection (and that it allows web apps).`)
    }
    throw e
  } finally {
    clearTimeout(timer)
  }
}

export function query(params: Record<string, string | number | undefined>) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v))
  return q.toString()
}
