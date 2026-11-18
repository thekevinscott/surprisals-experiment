export function queryError(cause, signal) {
  // Reading a response body can throw a generic AbortError instead of our reason.
  const error = signal.aborted ? signal.reason : cause
  return error?.name === 'AbortError' ? '' : error.message
}
