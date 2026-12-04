/**
 * Couch Tater web: Real-Debrid helper (Cloudflare Worker, free plan).
 *
 * Real-Debrid's API doesn't let web pages call it directly, so the car's browser is blocked.
 * This worker forwards the app's requests to api.real-debrid.com and adds the header that
 * lets the page read the answer. It only talks to Real-Debrid and stores nothing.
 *
 * Optional: set ALLOWED_ORIGIN (a Worker variable) to your site, e.g. https://thisgeekrh.github.io
 */
export default {
  async fetch(request, env) {
    const origin = env.ALLOWED_ORIGIN || '*'
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400'
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

    const url = new URL(request.url)
    if (!url.pathname.startsWith('/rest/1.0/')) return new Response('Not found', { status: 404, headers: cors })

    const target = 'https://api.real-debrid.com' + url.pathname + url.search
    const headers = new Headers()
    for (const h of ['Authorization', 'Content-Type']) {
      const v = request.headers.get(h)
      if (v) headers.set(h, v)
    }
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer()
    })
    const out = new Response(upstream.body, upstream)
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v)
    return out
  }
}
