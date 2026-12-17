import {viewerFetch as fetch} from '../composables/staticResources.js'
export async function queryJson(url, signal) {
  const response = await fetch(url, {signal, cache:'no-store'})
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
  return await response.json()
}
