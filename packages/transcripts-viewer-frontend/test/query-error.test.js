import {test} from 'node:test'
import assert from 'node:assert/strict'
import {queryError} from '../src/utils/query-error.js'

test('response-body abort preserves timeout reason; ordinary cancellation is silent', () => {
  const generic = new DOMException('Fetch is aborted', 'AbortError')
  const timeout = new AbortController()
  timeout.abort(new Error('Query exceeded 500 ms: /api/runs/index'))
  assert.equal(queryError(generic, timeout.signal), 'Query exceeded 500 ms: /api/runs/index')
  const cancelled = new AbortController()
  cancelled.abort()
  assert.equal(queryError(generic, cancelled.signal), '')
  const active = new AbortController()
  assert.equal(queryError(new Error('HTTP 500'), active.signal), 'HTTP 500')
})
