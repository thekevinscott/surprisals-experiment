// The build flag leaves the live viewer's transport unchanged.
export const isStatic = import.meta.env?.VITE_STATIC_VIEWER === 'true'
const base = import.meta.env?.BASE_URL ?? '/'
export const snapshotUrl = url => `${base}data${url}.json`
// Keep a small set of immutable indexes while blocks enter and leave the viewport.
const indexes = new Map()

async function response(url, options) {
  const result = await fetch(url, options)
  if (!result.ok) throw Error(`HTTP ${result.status}: ${url}`)
  return result
}

export async function staticJson(url, signal) {
  const range = url.match(/^(\/api\/runs\/[^/]+)\/transcript-blocks\/(\d+)\/(\d+)\/(.+)$/)
  if (!range) {
    if (indexes.has(url)) return indexes.get(url)
    const value = await (await response(snapshotUrl(url), {signal})).json()
    if (url.includes('/transcripts/') || url.endsWith('/files')) {
      if (indexes.size >= 8) indexes.delete(indexes.keys().next().value)
      indexes.set(url, value)
    }
    return value
  }
  const [, root, start, end, path] = range
  const metadata = await staticJson(`${root}/transcripts/${path}`, signal)
  const blocks = metadata.blocks.slice(Number(start), Number(end))
  if (!blocks.length) return {blocks: []}
  const first = blocks[0].start, last = blocks.at(-1).end
  if (first === last) return {blocks: blocks.map(({index}) => ({index, raw: ''}))}
  // Distinct URLs avoid CDN caches reusing one byte range for another.
  const remote = new URL(metadata.url)
  remote.searchParams.set('range', `${first}-${last - 1}`)
  const result = await response(remote.href, {signal, headers: {Range: `bytes=${first}-${last - 1}`}})
  if (result.status === 206 && !result.headers.get('Content-Range')?.startsWith(`bytes ${first}-${last - 1}/`)) {
    throw Error('Transcript byte range does not match the snapshot')
  }
  const bytes = new Uint8Array(await result.arrayBuffer())
  const offset = result.status === 206 ? first : 0
  if (bytes.length < last - offset) throw Error('Transcript is shorter than the snapshot')
  const decoder = new TextDecoder('utf-8', {ignoreBOM: true})
  return {blocks: blocks.map(({index, start, end}) => ({index, raw: decoder.decode(bytes.slice(start - offset, end - offset))}))}
}

export async function staticFile(url, signal) {
  url = url.replace('/problem/', '/files/problem/')
  const match = url.match(/^(\/api\/runs\/[^/]+)\/files\/(.*)$/)
  if (!match) throw Error(`File not published in this snapshot: ${url}`)
  const files = await staticJson(`${match[1]}/files`, signal)
  const file = files[decodeURIComponent(match[2])]
  if (!file) throw Error(`File not published in this snapshot: ${match[2]}`)
  return file
}

export async function staticText(url, signal) {
  const file = await staticFile(url, signal)
  if ('text' in file) return file.text // directory listing, never a source body
  return new TextDecoder('utf-8', {ignoreBOM: true}).decode(await (await response(file.url, {signal})).arrayBuffer())
}

export const rawFileUrl = async (url, signal) => isStatic ? (await staticFile(url, signal)).url : url
