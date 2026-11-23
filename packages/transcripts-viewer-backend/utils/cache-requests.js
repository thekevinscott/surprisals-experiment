// Install once per Fastify instance. Its persisted database is fixed until restart.
export function cacheRequests(app) {
  const responses = new Map()
  const eligible = request => request.method === 'GET' && !request.url.startsWith('/api/studies/guess-the-arm/') && !request.headers.accept?.includes('text/event-stream')
  app.addHook('onRequest', async (request, reply) => {
    if (!eligible(request)) return
    const cached = responses.get(request.url)
    if (cached) return reply.type(cached.type).send(cached.payload)
  })
  app.addHook('onSend', async (request, reply, payload) => {
    if (eligible(request) && reply.statusCode === 200 && (typeof payload === 'string' || Buffer.isBuffer(payload))) {
      responses.set(request.url, {payload, type: reply.getHeader('content-type')})
    }
    return payload
  })
  app.addHook('onClose', async () => { responses.clear() })
}
