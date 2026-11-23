import {createHash} from 'node:crypto'
import {readFile, mkdir, appendFile} from 'node:fs/promises'
import {join} from 'node:path'
const itemsSql = await readFile(new URL('./items.sql', import.meta.url), 'utf8')
const resultsSql = await readFile(new URL('./results.sql', import.meta.url), 'utf8')

export function registerStudy(app, database, directory) {
  const folder = join(directory, 'studies', 'guess-the-arm')
  const file = join(folder, 'responses.jsonl')
  let selection
  async function items() {
    selection ??= database().query(itemsSql).then(rows => rows.map(row => ({...row,
      item_id: createHash('sha256').update(`guess-the-arm:v1:${row.turn_id}`).digest('hex'),
    })).sort((a, b) => a.item_id.localeCompare(b.item_id))).catch(error => {selection = undefined; throw error})
    return selection
  }
  async function responses() {
    let text
    try { text = await readFile(file, 'utf8') } catch (error) { if (error.code === 'ENOENT') return new Map(); throw error }
    return new Map(text.split('\n').filter(Boolean).map(line => {const row = JSON.parse(line); return [row.item_id, row]}))
  }
  app.get('/api/studies/guess-the-arm/items', async () => {
    const saved = await responses()
    return {items: (await items()).map(({item_id, text}) => ({item_id, text,
      guess: saved.get(item_id)?.guess ?? null, note: saved.get(item_id)?.note ?? '',
    }))}
  })
  app.post('/api/studies/guess-the-arm/responses', {schema: {body: {
    type: 'object', additionalProperties: false, required: ['item_id', 'guess', 'note'],
    properties: {item_id: {type: 'string'}, guess: {enum: ['characters', 'surprisal']}, note: {type: 'string'}},
  }}}, async (request, reply) => {
    const item = (await items()).find(item => item.item_id === request.body.item_id)
    if (!item) return reply.code(404).send({error: 'Unknown study item'})
    await mkdir(folder, {recursive: true})
    await appendFile(file, `${JSON.stringify({...item, ...request.body, timestamp: new Date().toISOString()})}\n`)
    return {saved: true}
  })
  app.get('/api/studies/guess-the-arm/results', async () => {
    const saved = await responses()
    const rows = (await items()).map(item => ({...item, guess: saved.get(item.item_id)?.guess ?? null,
      note: saved.get(item.item_id)?.note ?? '',
      correct: saved.has(item.item_id) ? saved.get(item.item_id).guess === item.arm : null,
    }))
    return {items: rows, totals: await database().query(resultsSql, {items: JSON.stringify(rows)})}
  })
}
