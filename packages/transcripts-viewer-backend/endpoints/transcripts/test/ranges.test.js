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
    assert.deepEqual(range.roles, ['system', 'record', 'system', 'record', 'record'])
    assert.deepEqual(range.has_reasoning, [0, 0, 0, 0, 0])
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


test('first response supplies ordered roles and split flags, including incomplete records', async () => {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('CREATE TABLE transcripts(id TEXT PRIMARY KEY); CREATE TABLE transcript_rows(transcript_id TEXT, position INTEGER, content TEXT);')
  const db = {query: async (sql, params) => Array.isArray(params) ? sqlite.prepare(sql).all(...params) : sqlite.prepare(sql).all(params)}
  try {
    sqlite.prepare('INSERT INTO transcripts VALUES (?)').run('roles')
    const lines = ['{"role":"assistant","reasoning":"thinking","content":"answer"}', '{"message":{"role":"user"}}', '{"type":"session"}', JSON.stringify(''), JSON.stringify('{"role":'), '{"role":"assistant","reasoning":""}']
    for (const position of [5, 2, 0, 4, 1, 3]) sqlite.prepare('INSERT INTO transcript_rows VALUES (?, ?, ?)').run('roles', position, lines[position])
    const response = await getTranscript(db, 'roles', 5, 5)
    assert.deepEqual(response.roles, ['assistant', 'user', 'session', 'record', 'record', 'assistant'])
    assert.deepEqual(response.has_reasoning, [1, 0, 0, 0, 0, 0])
    assert.equal(response.total, 6)
    sqlite.prepare('INSERT INTO transcript_rows VALUES (?, ?, ?)').run('roles', 6, JSON.stringify({message:{role:'assistant',content:[{type:'thinking',thinking:''},{type:'text',text:'body'},{type:'thinking',thinking:'second'}]}}))
    const split = await getTranscript(db, 'roles', 0, 0)
    assert.equal(split.roles[6], 'assistant')
    assert.equal(split.has_reasoning[6], 2)
  } finally { sqlite.close() }
})
