import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {getTranscript} from '../index.js'

test('inclusive row bounds and transport chunks preserve complete original records', async () => {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('CREATE TABLE transcripts(id TEXT PRIMARY KEY); CREATE TABLE transcript_rows(transcript_id TEXT, position INTEGER, content JSON, PRIMARY KEY(transcript_id, position));')
  const db = {query: async (sql, params) => Array.isArray(params) ? sqlite.prepare(sql).all(...params) : sqlite.prepare(sql).all(params)}
  const original = ['{"role":"system","content":"repeat"}', '""', '{"role":"system","content":"repeat"}', JSON.stringify('🙂'.repeat(40000)), JSON.stringify('{"role":')]
  try {
    sqlite.prepare('INSERT INTO transcripts VALUES (?)').run('example')
    original.forEach((content, position) => sqlite.prepare('INSERT INTO transcript_rows VALUES (?, ?, ?)').run('example', position, content))
    const range = await getTranscript(db, 'example', 0, 2)
    assert.deepEqual(range.rows.map(row => row.content), original.slice(0, 3))
    assert.equal((await getTranscript(db, 'example', 0, 0)).rows.length, 1)
    assert.equal(await getTranscript(db, 'missing', 0, 0), undefined)
    assert.deepEqual((await getTranscript(db, 'example', 99, 99)).rows, [])
    await assert.rejects(() => getTranscript(db, 'example', 2, 1), {statusCode: 400})
    let start = 0, combined = ''
    do {
      const {rows: [row]} = await getTranscript(db, 'example', 3, 3, start)
      assert.ok([...row.content].length <= 32768)
      combined += row.content
      start = row.next
      if (start >= row.content_length) break
    } while (true)
    assert.equal(combined, original[3])
    assert.equal((await getTranscript(db, 'example', 4, 4)).rows[0].content, original[4])
  } finally { sqlite.close() }
})
