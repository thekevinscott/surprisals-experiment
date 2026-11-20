import {test} from 'node:test'
import assert from 'node:assert/strict'
import {queryError} from '../src/utils/query-error.js'

test('caller cancellation is silent; request errors remain visible', () => {
  const generic = new DOMException('Fetch is aborted', 'AbortError')
  const cancelled = new AbortController()
  cancelled.abort()
  assert.equal(queryError(generic, cancelled.signal), '')
  const active = new AbortController()
  assert.equal(queryError(generic, active.signal), '')
  assert.equal(queryError(new Error('HTTP 500'), active.signal), 'HTTP 500')
})
