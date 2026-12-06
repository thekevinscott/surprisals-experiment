import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, mkdir, readFile, writeFile, rm, symlink} from 'node:fs/promises'
import {join, dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {DatabaseSync} from 'node:sqlite'
import {screen, screenSample} from './index.js'
import {getTranscript} from '../../transcripts/index.js'
const execute = promisify(execFile)
const schema = await readFile(new URL('../../../lib/schema.sql', import.meta.url), 'utf8')
const refresh = new URL('../../../scripts/refresh-screen.mjs', import.meta.url)

test('screen snapshot pairs runs, preserves each advice/cell, distinguishes nulls, and refreshes exact sample artifacts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'screen-test-'))
  const source = join(root, 'source.db'), destination = join(root, 'screen.db'), refreshed = join(root, 'refreshed.db')
  const alias = join(root, 'alias')
  await symlink(root, alias)
  async function file(path, content) {
    const target = join(root, path)
    await mkdir(dirname(target), {recursive:true})
    await writeFile(target, typeof content === 'string' ? content : JSON.stringify(content))
  }
  async function cell(id, run, advice, outcomes, passed) {
    await file(`screen/runs/${id}/run.json`, {params:{'source-run':run, effort:'medium'}})
    if (outcomes) await file(`screen/runs/${id}/summary.json`, {source_run:run, advice:`advices/${advice}`, effort:'medium', all_passed:outcomes, passed})
  }
  const sourceDb = new DatabaseSync(source)
  sourceDb.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;')
  sourceDb.exec(schema)
  sourceDb.prepare('INSERT INTO runs(id) VALUES (?)').run('runs/c')
  sourceDb.prepare('INSERT INTO runs(id) VALUES (?)').run('runs/s')
  sourceDb.prepare('INSERT INTO params(run_id,"cap-strategy","problem-dir") VALUES (?,?,?)').run('runs/c','characters','data/0001')
  sourceDb.prepare('INSERT INTO params(run_id,"cap-strategy","problem-dir") VALUES (?,?,?)').run('runs/s','surprisal','data/0001')
  for (const [id, content] of [['runs/c/advices/final','😀 final'], ['runs/c/advices/earlier','earlier advice'], ['runs/s/advices/final','surprisal final']]) {
    sourceDb.prepare('INSERT INTO advices(id,content) VALUES (?,?)').run(id, content)
  }
  sourceDb.prepare('INSERT INTO transcripts(id) VALUES (?)').run('original')
  sourceDb.prepare('INSERT INTO transcript_rows VALUES (?,0,?)').run('original','{"role":"system","content":"keep"}')
  const full = Array(20).fill(true), failed = [...Array(17).fill(true), false, false, false]
  await cell('pass','c','final',[...Array(18).fill(true),false,false],18)
  await cell('earlier','c','earlier',failed,17)
  await cell('infra','s','final',[...Array(19).fill(true),null],19)
  await cell('running','s')
  await cell('short','c','final',[true],1)
  const sample = 'surprisal/runs/c/advices/final/screen/medium/ts/0/attempts'
  const transcriptPath = `${sample}/1/transcripts/--solution--/t.jsonl`
  const original = '{"role":"system","content":"repeat"}\n\n{"role":"system","content":"repeat"}\n{"role":"assistant","content":\n'
  const tests = '{\n  "all_passed": true, "passed": 1, "total": 1, "cases": [{"index": 0, "passed": true, "stdout": "ok\\n"}]\n}\n'
  await file(`${sample}/0/generation.json`, {timed_out:true})
  await file(`${sample}/1/generation.json`, {exit_code:0})
  await file(`${sample}/1/tests.json`, tests)
  await file(transcriptPath, original)
  await file('surprisal/runs/c/advices/final/post-check/medium/ts/0/attempts/0/tests.json', {excluded:true})
  let sqlite
  try {
    await execute(process.execPath, [refresh.pathname, alias, source, destination])
    sqlite = new DatabaseSync(destination)
    const db = {query:async(sql,params) => Array.isArray(params) ? sqlite.prepare(sql).all(...params) : params ? sqlite.prepare(sql).all(params) : sqlite.prepare(sql).all()}
    const result = await screen(db)
    assert.equal(result.problems.length,1)
    const pair = result.problems[0]
    assert.equal(pair.problem,'0001')
    assert.equal(pair.characters.length,1); assert.equal(pair.surprisal.length,1)
    const cells = [...pair.characters[0].cells, ...pair.surprisal[0].cells]
    assert.deepEqual(Object.fromEntries(cells.map(cell => [cell.id,cell.status])), {
      'screen/runs/earlier':'FAIL', 'screen/runs/pass':'PASS', 'screen/runs/short':'UNFINISHED',
      'screen/runs/infra':'UNFINISHED', 'screen/runs/running':'RUNNING',
    })
    const passed = cells.find(cell => cell.id === 'screen/runs/pass')
    assert.equal(passed.length,7); assert.equal(passed.content,'😀 final')
    assert.equal(passed.passed,18); assert.equal(passed.samples.length,20)
    assert.deepEqual(passed.samples[19],{position:19,passed:0})
    const {attempts} = await screenSample(db, passed.id, 0)
    assert.deepEqual(attempts.map(attempt => attempt.position),[0,1])
    assert.deepEqual(attempts[0].generation,{timed_out:true})
    assert.equal(attempts[0].tests,null)
    assert.equal(attempts[1].tests,tests)
    assert.equal(attempts[1].transcripts.length,1)
    const id = attempts[1].transcripts[0].id
    const transcript = await getTranscript(db,id,0,99)
    const lines = transcript.rows.map(row => {const parsed=JSON.parse(row.content); return typeof parsed==='string'?parsed:row.content})
    assert.equal(lines.join('\n')+'\n',original)
    assert.equal(transcript.total,4)
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM screen_files').get().n,4)
    assert.equal((await getTranscript(db,'original',0,0)).rows[0].content,'{"role":"system","content":"keep"}')
    sqlite.close(); sqlite=null
    await cell('running','s','final',full,20)
    await file(transcriptPath,'{"role":"assistant","content":"complete"}\n')
    await execute(process.execPath,[refresh.pathname,root,destination,refreshed])
    sqlite=new DatabaseSync(refreshed)
    assert.equal((await screen(db)).problems[0].surprisal[0].cells.find(c=>c.id==='screen/runs/running').status,'PASS')
    assert.equal((await getTranscript(db,id,0,99)).total,1)
    assert.equal((await getTranscript(db,'original',0,0)).total,1)
    const untouched=new DatabaseSync(source,{readOnly:true})
    assert.equal(untouched.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='screen_cells'").get().n,0)
    untouched.close()
  } finally {sqlite?.close(); sourceDb.close(); await rm(root,{recursive:true,force:true})}
})
