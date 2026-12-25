/**
 * The one thing on the site that is not a plain file. Safari only plays video from a server that can send part of it,
 * and Cloudflare's file hosting always sends the whole.
 */
export default {
  async fetch(request, env) {
    const whole = await env.ASSETS.fetch(new Request(request.url, { method: request.method }))
    const headers = new Headers(whole.headers)
    headers.set('Accept-Ranges', 'bytes')
    const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '') ?? []
    if (!whole.ok || request.method !== 'GET' || !(first || last)) return new Response(whole.body, { status: whole.status, headers })

    const bytes = await whole.arrayBuffer()
    const size = bytes.byteLength
    // "-500" asks for the last 500 bytes.
    const from = first ? Number(first) : Math.max(0, size - Number(last))
    const to = first && last ? Math.min(Number(last), size - 1) : size - 1
    if (from > to) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    headers.set('Content-Range', `bytes ${from}-${to}/${size}`)
    headers.set('Content-Length', String(to - from + 1))
    return new Response(bytes.slice(from, to + 1), { status: 206, headers })
  },
}
