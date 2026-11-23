import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFile} from 'node:fs/promises'
const sql = await readFile(new URL('./chain.sql', import.meta.url), 'utf8')
const views = await readFile(new URL('../../../lib/views.sql', import.meta.url), 'utf8')
test('chain entries use existing improvements rule; reruns exclude entry and weight advice equally', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE params(run_id,problem_id,"cap-strategy");
      CREATE TABLE windows(id,run_id,position INTEGER); CREATE TABLE forks(id,window_id,position);
      CREATE TABLE settings(run_id,fork_turns INTEGER,window_solo_turns INTEGER,t_samples INTEGER);
      CREATE TABLE turns(id,fork_id,position INTEGER); CREATE TABLE turn_advice(turn_id,advice_id);
      CREATE TABLE advices(id,content,score); CREATE TABLE ts(id,turn_id,position,passed);
      CREATE TABLE test_results(t_id,passed);`)
    for (const name of ['successful_advice','advice_improvements']) {
      db.exec(views.match(new RegExp(`CREATE VIEW ${name} AS[\\s\\S]*?;`))[0])
    }
    for (const arm of ['characters','surprisal']) {
      db.prepare('INSERT INTO params VALUES (?,?,?)').run(arm,'0002',arm)
      db.prepare('INSERT INTO settings VALUES (?,0,100,1)').run(arm)
      db.prepare('INSERT INTO windows VALUES (?,?,0)').run(arm,arm)
      db.prepare('INSERT INTO forks VALUES (?,?,0)').run(arm,arm)
    }
    let n=0
    function turn(arm,advice,text,score,passed) {
      const id=++n
      db.prepare('INSERT OR IGNORE INTO advices SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM advices WHERE id=?)').run(advice,text,score,advice)
      db.prepare('INSERT INTO turns VALUES (?,?,?)').run(id,arm,id-1)
      db.prepare('INSERT INTO turn_advice VALUES (?,?)').run(id,advice)
      db.prepare('INSERT INTO ts VALUES (?,?,0,?)').run(id,id,passed)
      if(passed !== null) db.prepare('INSERT INTO test_results VALUES (?,?)').run(id,passed)
    }
    turn('characters','c1','😀a',10,1) // accepted entry
    turn('characters','c1','😀a',10,0)
    turn('characters','c1','😀a',10,0)
    turn('characters','c2','ab',5,1) // lower score enters chain
    turn('characters','c2','ab',5,1)
    turn('characters','c2','ab',5,null)
    turn('characters','not-improved','xy',8,1)
    turn('characters','not-improved','xy',8,0)
    turn('characters','no-rerun','xy',4,1)
    turn('surprisal','s1','ab',10,1)
    turn('surprisal','s1','ab',10,1)
    const r=JSON.parse(db.prepare(sql).get().result)
    assert.deepEqual(r.coverage,[{arm:'characters',chain_advices:3,rerun_advices:2,other_turns:4},{arm:'surprisal',chain_advices:1,rerun_advices:1,other_turns:1}])
    assert.equal(r.problems[0].characters_rate,.5) // average 0 and 1, not pooled 1/3
    assert.equal(r.problems[0].difference,.5)
    assert.equal(r.pooled[0].bin,2)
    assert.equal(r.pooled[0].turns,2)
    assert.equal(r.pooled[0].samples,3)
    assert.equal(r.pooled[0].pass_rate,.5)
    assert.equal(r.excluded[0].null_samples,1)
    turn('characters','null-only','abcd',3,1)
    turn('characters','null-only','abcd',3,null)
    turn('surprisal','s2','abcd',3,1)
    turn('surprisal','s2','abcd',3,1)
    const nullResult=JSON.parse(db.prepare(sql).get().result)
    assert.equal(nullResult.problems[0].shared_bins,2)
    assert.equal(nullResult.problems[0].difference,null)
  } finally {db.close()}
})
