import {queryError} from './query-error.js'
export async function queryJson(url, signal) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(new Error(`Query exceeded 500 ms: ${url}`)), 500)
  const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
  try {
    const response = await fetch(url, {signal:combined, cache:'no-store'})
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
    return await response.json()
  } catch (cause) { throw new Error(queryError(cause, combined)) }
  finally { clearTimeout(timeout) }
}
