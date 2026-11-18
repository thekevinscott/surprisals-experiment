import {test} from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import {cacheRequests} from './cache-requests.js'

test('global cache serves successful GETs, isolates parameters, and retries failures', async () => {
  const app = Fastify()
  cacheRequests(app)
  let calls = 0
  app.get('/query', async request => ({call: ++calls, phase: request.query.phase}))
  app.get('/failure', async (_request, reply) => { calls++; return reply.code(500).send({error: 'failed'}) })
  app.get('/buffer', async () => { calls++; return Buffer.from('original transcript') })
  app.post('/query', async () => ({call: ++calls}))
  try {
    const first = await app.inject('/query?phase=parallel')
    const second = await app.inject('/query?phase=parallel')
    assert.equal(second.body, first.body)
    assert.equal(second.headers['content-type'], first.headers['content-type'])
    assert.equal(calls, 1)
    await app.inject('/query?phase=solo')
    assert.equal(calls, 2)
    await app.inject('/failure')
    await app.inject('/failure')
    assert.equal(calls, 4)
    await app.inject({method: 'POST', url: '/query'})
    await app.inject({method: 'POST', url: '/query'})
    assert.equal(calls, 6)
    const buffer = await app.inject('/buffer')
    assert.equal((await app.inject('/buffer')).body, buffer.body)
    assert.equal(calls, 7)
    await app.inject({url: '/query?phase=parallel', headers: {accept: 'text/event-stream'}})
    assert.equal(calls, 8)
  } finally { await app.close() }
})

test('cached responses remain correct for compressed and uncompressed clients', async () => {
  const {default: compress} = await import('@fastify/compress')
  const {gunzipSync} = await import('node:zlib')
  const app = Fastify()
  app.register(compress, {encodings: ['gzip']})
  cacheRequests(app)
  let calls = 0
  const original = {text: 'Original transcript\n'.repeat(1000)}
  app.after(() => app.get('/large', () => {calls++; return original}))
  try {
    for (const encoding of ['gzip', 'gzip', 'identity', 'gzip']) {
      const response = await app.inject({url: '/large', headers: {'accept-encoding': encoding}})
      assert.equal(response.headers['content-encoding'], encoding === 'gzip' ? 'gzip' : undefined)
      const text = encoding === 'gzip' ? gunzipSync(response.rawPayload).toString() : response.body
      assert.deepEqual(JSON.parse(text), original)
    }
    assert.equal(calls, 1)
  } finally { await app.close() }
})
