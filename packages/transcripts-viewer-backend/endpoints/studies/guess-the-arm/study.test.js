import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFile, mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import Fastify from 'fastify'
import {registerStudy} from './index.js'
import {cacheRequests} from '../../../utils/cache-requests.js'
const sql = await readFile(new URL('./items.sql', import.meta.url), 'utf8')
function fixture() {
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE best_advice_per_problem(problem, strategy, run_id, turn_id, content);
    CREATE TABLE windows(id, run_id, position); CREATE TABLE forks(id, window_id, position);
    CREATE TABLE turns(id, fork_id, position); CREATE TABLE successful_advice(turn_id, content);`)
  function pair(problem, both = true) {
    db.prepare('INSERT INTO best_advice_per_problem VALUES (?, ?, ?, ?, ?)').run(problem, 'surprisal', `s${problem}`, `s${problem}t`, '😀abc')
    if (!both) return
    db.prepare('INSERT INTO best_advice_per_problem VALUES (?, ?, ?, ?, ?)').run(problem, 'characters', `c${problem}`, `c${problem}t`, 'zzz')
    db.prepare('INSERT INTO windows VALUES (?, ?, 0)').run(`w${problem}`, `c${problem}`)
    db.prepare('INSERT INTO forks VALUES (?, ?, 0)').run(`f${problem}`, `w${problem}`)
    for (const [position, text, passed] of [[0,'abc',true],[1,'abcde',true],[2,'abcd',false],[3,'abcde',true]]) {
      const id = `${problem}t${position}`
      db.prepare('INSERT INTO turns VALUES (?, ?, ?)').run(id, `f${problem}`, position)
      if (passed) db.prepare('INSERT INTO successful_advice VALUES (?, ?)').run(id, text)
    }
  }
  for (const problem of ['0002','0010','0064','1000']) pair(problem)
  pair('2000', false)
  db.prepare('INSERT INTO best_advice_per_problem VALUES (?, ?, ?, ?, ?)').run('3000','characters','c3000','c3000t','only characters')
  return db
}
test('selection excludes read/unpaired problems, uses code points and nearest passed text, latest tied occurrence', () => {
  const db = fixture()
  try {
    const items = db.prepare(sql).all()
    assert.equal(items.length, 2)
    assert.ok(items.every(item => item.problem === '1000'))
    const anchor = items.find(item => item.arm === 'surprisal')
    const match = items.find(item => item.arm === 'characters')
    assert.equal(anchor.length, 4)
    assert.equal(match.length, 5)
    assert.equal(match.turn_id, '1000t3')
    assert.equal(match.partner_length, anchor.length)
    db.exec("INSERT INTO turns VALUES ('exact', 'f1000', -1); INSERT INTO successful_advice VALUES ('exact', 'abcd')")
    assert.equal(db.prepare(sql).all().find(item => item.arm === 'characters').turn_id, 'exact')
  } finally {db.close()}
})
test('items stay blind; submissions append, latest wins and survives endpoint restart', async () => {
  const db = fixture(), directory = await mkdtemp(join(tmpdir(),'study-test-'))
  const database = {query: async (sql, params = {}) => db.prepare(sql).all(params)}
  async function app() {const app = Fastify(); cacheRequests(app); registerStudy(app, () => database, directory); await app.ready(); return app}
  let api = await app()
  try {
    const first = (await api.inject('/api/studies/guess-the-arm/items')).json()
    for (const item of first.items) assert.deepEqual(Object.keys(item).sort(), ['guess','item_id','note','text'])
    const id = first.items[0].item_id
    for (const guess of ['characters','surprisal']) {
      const response = await api.inject({method:'POST', url:'/api/studies/guess-the-arm/responses', payload:{item_id:id, guess, note:'test'}})
      assert.equal(response.statusCode, 200)
    }
    assert.equal((await api.inject('/api/studies/guess-the-arm/items')).json().items[0].guess, 'surprisal')
    await api.close(); api = await app()
    const next = (await api.inject('/api/studies/guess-the-arm/items')).json()
    assert.deepEqual(next.items.map(item=>item.item_id), first.items.map(item=>item.item_id))
    assert.equal(next.items[0].guess, 'surprisal')
    const rows = (await readFile(join(directory,'studies/guess-the-arm/responses.jsonl'),'utf8')).trim().split('\n').map(JSON.parse)
    assert.equal(rows.length, 2)
    for (const row of rows) for (const key of ['timestamp','arm','problem','run_id','turn_id','length','partner_length']) assert.ok(key in row)
    const result = (await api.inject('/api/studies/guess-the-arm/results')).json()
    assert.equal(result.totals.find(row=>row.arm==='overall').answered, 1)
  } finally {await api.close(); db.close(); await rm(directory,{recursive:true})}
})
