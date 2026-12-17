export function queryError(cause, signal) {
  return signal?.aborted || cause?.name === 'AbortError' ? '' : cause.message
}
