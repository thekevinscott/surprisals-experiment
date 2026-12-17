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
import {views} from '../../../lib/views.js'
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
  sourceDb.exec(views)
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
  await file('screen/runs/floor/run.json', {params:{'source-run':'s', effort:'medium'}})
  await file('screen/runs/floor/summary.json', {source_run:'s', input:'question', problem_id:'0001', effort:'medium', all_passed:full, passed:20})
  sourceDb.prepare('INSERT INTO problems(id,"question.txt") VALUES (?,?)').run('0001','Original question')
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
    assert.deepEqual(result.steps_back, {buckets:[{label:'0',characters:0,surprisal:0},{label:'Walking',characters:1,surprisal:1}],
      arms:[{arm:'characters',n:1,accepted:0,median:null},{arm:'surprisal',n:1,accepted:0,median:null}]})
    assert.equal(result.walkback_density_cost,null)
    assert.equal(result.problems.length,1)
    const pair = result.problems[0]
    assert.equal(pair.problem,'0001')
    assert.equal(pair.characters.length,1); assert.equal(pair.surprisal.length,1)
    assert.equal(pair.characters[0].arm,'characters'); assert.equal(pair.characters[0].total_turns,0)
    assert.equal(pair.surprisal[0].arm,'surprisal')
    const cells = [...pair.characters[0].cells, ...pair.surprisal[0].cells]
    assert.deepEqual(Object.fromEntries(cells.map(cell => [cell.id,cell.status])), {
      'screen/runs/earlier':'FAIL', 'screen/runs/pass':'PASS', 'screen/runs/short':'UNFINISHED',
      'screen/runs/infra':'UNFINISHED', 'screen/runs/running':'RUNNING', 'screen/runs/floor':'PASS',
    })
    const floor = cells.find(cell => cell.id === 'screen/runs/floor')
    assert.equal(floor.advice_id,null); assert.equal(floor.is_question,1); assert.equal(floor.content,'Original question')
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
    const originalSummary=JSON.stringify({source_run:'c',accepted:'advices/earlier',steps_back:1,history:[
      {advice:'advices/final',chars:7,passed:17,all_passed:failed},
      {advice:'advices/earlier',chars:14,passed:20,all_passed:full},
    ]},null,2)+'\n\n'
    await file('walkback/runs/walked/summary.json',originalSummary)
    await file('walkback/runs/floor/summary.json',{source_run:'s',accepted:'question',steps_back:1,history:[
      {advice:'advices/final',chars:15,passed:17,all_passed:failed},
      {advice:'question',chars:17,passed:20,all_passed:full},
    ]})
    sqlite.close(); sqlite=null
    const walked=join(root,'walked.db')
    await execute(process.execPath,[refresh.pathname,root,refreshed,walked])
    sqlite=new DatabaseSync(walked)
    const walkedResult=await screen(db)
    assert.deepEqual(walkedResult.steps_back, {buckets:[{label:'0',characters:0,surprisal:0},{label:'1',characters:1,surprisal:0},{label:'Original question',characters:0,surprisal:1}],
      arms:[{arm:'characters',n:1,accepted:1,median:1},{arm:'surprisal',n:1,accepted:1,median:1}]})
    assert.deepEqual(walkedResult.walkback_cost.find(panel=>panel.arm==='characters'), {
      arm:'characters',n:1,unchanged:0,mean_final:7,mean_accepted:14,mean_percent:100,mean_absolute:7,
      points:[{run:'runs/c',problem:'0001',steps_back:1,final:7,accepted:14,percent:100,absolute:7,final_advice:'😀 final',accepted_advice:'earlier advice'}],
    })
    assert.equal(walkedResult.walkback_cost.find(panel=>panel.arm==='surprisal').points[0].accepted_advice,'Original question')
    assert.equal(walkedResult.walkback_cost.find(panel=>panel.arm==='surprisal').points[0].absolute,null)
    assert.equal(walkedResult.walkback_cost.find(panel=>panel.arm==='surprisal').mean_absolute,null)
    assert.equal(walkedResult.walkback_density_cost.mean_absolute,null)
    assert.equal(walkedResult.walkback_density_cost.points[0].final,null)
    assert.equal(walkedResult.walkback_density_cost.points[0].accepted,null)
    assert.equal(walkedResult.walkback_length_cost,undefined)
    const history=walkedResult.problems[0]
    const recorded=history.characters[0].walkbacks[0]
    assert.deepEqual(recorded.accepted,{advice_id:'runs/c/advices/earlier',content:'earlier advice',steps_back:1,passed:20})
    assert.deepEqual(recorded.history.map(step=>[step.advice_id,step.passed]),[['runs/c/advices/final',17],['runs/c/advices/earlier',20]])
    assert.deepEqual(history.characters[0].accepted_ids,['runs/c/advices/earlier'])
    const raw=sqlite.prepare("SELECT group_concat(json_extract(content,'$'),char(10) ORDER BY position) AS text FROM transcript_rows WHERE transcript_id='walkback/runs/walked/summary.json'").get().text
    assert.equal(raw,originalSummary)
    assert.equal(await getTranscript(db,'walkback/runs/walked/summary.json',0,99),undefined)
    assert.equal(history.surprisal[0].walkbacks[0].accepted.advice_id,'question')
    assert.equal(history.surprisal[0].walkbacks[0].accepted.content,'Original question')
    const earlier=history.characters[0].cells.find(c=>c.id==='walkback/runs/walked#history/1')
    assert.equal(earlier.advice_id,'runs/c/advices/earlier'); assert.equal(earlier.status,'PASS'); assert.equal(earlier.content,'earlier advice')
    const question=history.surprisal[0].cells.find(c=>c.id==='walkback/runs/floor#history/1')
    assert.equal(question.is_question,1); assert.equal(question.content,'Original question'); assert.equal(question.status,'PASS')
    assert.ok(history.characters[0].cells.some(c=>c.id==='screen/runs/earlier'))
    const {attempts:historyAttempts}=await screenSample(db,'walkback/runs/walked#history/0',0)
    assert.equal(historyAttempts.length,2); assert.equal(historyAttempts[1].tests,tests)
    sqlite.prepare('INSERT INTO runs(id) VALUES (?)').run('runs/unchanged')
    sqlite.prepare('INSERT INTO params(run_id,"cap-strategy","problem-dir") VALUES (?,?,?)').run('runs/unchanged','characters','data/0001')
    sqlite.prepare('INSERT INTO advices(id,content) VALUES (?,?)').run('runs/unchanged/advices/final','abc')
    sqlite.prepare('INSERT INTO transcripts(id) VALUES (?)').run('walkback/runs/unchanged/summary.json')
    sqlite.prepare('INSERT INTO transcript_rows VALUES (?,0,?)').run('walkback/runs/unchanged/summary.json',JSON.stringify(JSON.stringify({source_run:'unchanged',accepted:'advices/final',steps_back:0,history:[{advice:'advices/final',chars:3,passed:20}]})))
    const cost=(await screen(db)).walkback_cost.find(panel=>panel.arm==='characters')
    assert.equal(cost.n,2); assert.equal(cost.unchanged,1)
    assert.equal(cost.mean_final,5); assert.equal(cost.mean_accepted,8.5); assert.equal(cost.mean_percent,50); assert.equal(cost.mean_absolute,3.5)
    assert.equal(cost.points.find(point=>point.run==='runs/unchanged').percent,0)
    assert.equal(cost.points.find(point=>point.run==='runs/unchanged').absolute,0)
    // Surprisal differences must use bits, not advice character counts.
    sqlite.prepare('UPDATE advices SET score=?,tokens=? WHERE id=?').run(10.25,'[]','runs/s/advices/final')
    sqlite.prepare('INSERT INTO advices(id,content,score,tokens) VALUES (?,?,?,?)').run('runs/s/advices/earlier','longer accepted advice',25.5,'[]')
    sqlite.prepare('DELETE FROM transcript_rows WHERE transcript_id=?').run('walkback/runs/floor/summary.json')
    sqlite.prepare('INSERT INTO transcript_rows VALUES (?,0,?)').run('walkback/runs/floor/summary.json',JSON.stringify(JSON.stringify({source_run:'s',accepted:'advices/earlier',steps_back:1,history:[{advice:'advices/final'},{advice:'advices/earlier'}]})))
    const bits=(await screen(db)).walkback_cost.find(panel=>panel.arm==='surprisal')
    assert.equal(bits.points[0].final,10.25); assert.equal(bits.points[0].accepted,25.5)
    assert.equal(bits.points[0].absolute,15.25); assert.equal(bits.mean_absolute,15.25)
    // Preserve the direction of accepted minus final, not Math.abs(delta).
    sqlite.prepare('UPDATE advices SET score=? WHERE id=?').run(8.75,'runs/s/advices/earlier')
    const lower=(await screen(db)).walkback_cost.find(panel=>panel.arm==='surprisal')
    assert.equal(lower.points[0].absolute,-1.5); assert.equal(lower.mean_absolute,-1.5)
    sqlite.prepare('INSERT INTO runs(id) VALUES (?)').run('runs/same-length')
    sqlite.prepare('INSERT INTO params(run_id,"cap-strategy","problem-dir") VALUES (?,?,?)').run('runs/same-length','surprisal','data/0001')
    sqlite.prepare('INSERT INTO advices(id,content,score,tokens) VALUES (?,?,?,?)').run('runs/same-length/advices/final','😀xy',10,'[]')
    sqlite.prepare('INSERT INTO advices(id,content,score,tokens) VALUES (?,?,?,?)').run('runs/same-length/advices/earlier','xyz',12,'[]')
    sqlite.prepare('INSERT INTO transcripts(id) VALUES (?)').run('walkback/runs/same-length/summary.json')
    sqlite.prepare('INSERT INTO transcript_rows VALUES (?,0,?)').run('walkback/runs/same-length/summary.json',JSON.stringify(JSON.stringify({source_run:'same-length',accepted:'advices/earlier',steps_back:1,history:[{advice:'advices/final'},{advice:'advices/earlier'}]})))
    const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-10, `${actual} != ${expected}`)
    const density=(await screen(db)).walkback_density_cost
    assert.equal(density.n,2); assert.equal(density.unchanged,0)
    const [first,second]=density.points
    assert.deepEqual([first.final_bits,first.final_chars,first.accepted_bits,first.accepted_chars],[10.25,15,8.75,22])
    close(first.final,10.25/15); close(first.accepted,8.75/22)
    close(first.absolute,8.75/22-10.25/15)
    close(first.percent,100*(8.75/22-10.25/15)/(10.25/15))
    assert.deepEqual([second.final_chars,second.accepted_chars],[3,3]) // Unicode code points, not UTF-16 units.
    close(second.final,10/3); close(second.accepted,4); close(second.percent,20)
    close(density.mean_final,(first.final+second.final)/2)
    close(density.mean_accepted,(first.accepted+second.accepted)/2)
    close(density.mean_absolute,(first.absolute+second.absolute)/2)
    close(density.mean_percent,(first.percent+second.percent)/2)
    // Different bits AND lengths can still have exactly equal density.
    sqlite.prepare('UPDATE advices SET content=?,score=? WHERE id=?').run('abcdef',20,'runs/same-length/advices/earlier')
    const equal=(await screen(db)).walkback_density_cost
    assert.equal(equal.unchanged,1)
    assert.equal(equal.points[1].absolute,0); assert.equal(equal.points[1].percent,0)
    close(equal.mean_absolute,first.absolute/2); close(equal.mean_percent,first.percent/2)
    // Missing/zero denominators stay null, rather than becoming unchanged or Infinity.
    sqlite.prepare('UPDATE advices SET content=? WHERE id=?').run('','runs/same-length/advices/final')
    const empty=(await screen(db)).walkback_density_cost.points[1]
    assert.equal(empty.final,null); assert.equal(empty.absolute,null); assert.equal(empty.percent,null)
    sqlite.prepare('UPDATE advices SET content=?,score=? WHERE id=?').run('abc',0,'runs/same-length/advices/final')
    const zero=(await screen(db)).walkback_density_cost.points[1]
    assert.equal(zero.final,0); close(zero.absolute,20/6); assert.equal(zero.percent,null)
    const untouched=new DatabaseSync(source,{readOnly:true})
    assert.equal(untouched.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='screen_cells'").get().n,0)
    untouched.close()
  } finally {sqlite?.close(); sourceDb.close(); await rm(root,{recursive:true,force:true})}
})
