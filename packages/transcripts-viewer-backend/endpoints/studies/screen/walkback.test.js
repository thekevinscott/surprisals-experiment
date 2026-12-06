import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {DatabaseSync} from 'node:sqlite'
import {screenWalkback} from './index.js'
import {adviceHistory} from '../../advice-index/index.js'
const schema = await readFile(new URL('../../../lib/schema.sql', import.meta.url), 'utf8')
import {views} from '../../../lib/views.js'
const screenSchema = await readFile(new URL('../../../lib/screen-schema.sql', import.meta.url), 'utf8')

test('walk-back uses the exact slider chain, ignores off-chain screens, and reports acceptance distance and pending/floor states', async () => {
  const sqlite = new DatabaseSync(':memory:')
  const db = {query:async(sql,params) => sqlite.prepare(sql).all(params)}
  try {
    sqlite.exec(schema + screenSchema + views)
    sqlite.exec(`INSERT INTO runs(id) VALUES ('runs/c');
      INSERT INTO params VALUES ('runs/c','surprisal','data/0001');
      INSERT INTO settings(run_id,t_samples,fork_turns,window_solo_turns) VALUES ('runs/c',5,20,2);
      INSERT INTO problems(id,"question.txt") VALUES ('0001','Original problem');
      INSERT INTO windows VALUES ('w','runs/c',0);
      INSERT INTO forks(id,window_id,position) VALUES ('f','w',0);`)
    const advice = (id, content, score, tokens=null) => sqlite.prepare('INSERT INTO advices VALUES (?,?,?,?)').run(id,content,score,tokens)
    advice('a','long advice',11)
    advice('b','middle advice',6,'[]')
    advice('final','😀',1,'[]')
    advice('failed','bad',0)
    advice('partial','partial',0)
    advice('later','later passing advice',4)
    advice('unscored','unscored',null)
    function turn(position,id,outcomes=Array(5).fill(1)) {
      const tid=`t${position}`
      sqlite.prepare('INSERT INTO turns(id,fork_id,position) VALUES (?,\'f\',?)').run(tid,position)
      sqlite.prepare('INSERT INTO turn_advice VALUES (?,?)').run(tid,id)
      for (const [sample,passed] of outcomes.entries()) {
        const sid=`${tid}/ts/${sample}`
        sqlite.prepare('INSERT INTO ts VALUES (?,?,?,?)').run(sid,tid,sample,passed)
        if (passed !== null) sqlite.prepare('INSERT INTO test_results VALUES (?,?,0,\'\',\'\',?,\'done\')').run(sid,sid,passed)
      }
    }
    turn(0,'a'); turn(1,'b'); turn(2,'a'); turn(3,'failed',[1,1,1,1,0])
    turn(4,'partial',[1,1,1,1,null]); turn(5,'unscored'); turn(6,'final',[1,1,1,1,1,null]); turn(7,'later')
    function screen(id,adviceId,passed,outcomes) {
      sqlite.prepare('INSERT INTO screen_cells VALUES (?,\'runs/c\',\'medium\')').run(id)
      sqlite.prepare('INSERT INTO screen_results VALUES (?,?,\'medium\',?,?)').run(id,adviceId,JSON.stringify(outcomes),passed)
    }
    const outcomes = passed => Array.from({length:20},(_,i)=>i<passed)
    screen('final-fail','final',17,outcomes(17))
    screen('a-partial','a',19,[...Array(19).fill(true),null])
    let result=await screenWalkback(db,'runs/c')
    assert.deepEqual(result.points.map(p=>p.id),['a','b','later'])
    assert.deepEqual(result.points.map(p=>p.steps_back),[2,1,0])
    assert.deepEqual(result.points.map(p=>p.position),[0,1,2])
    assert.deepEqual(result.points.map(p=>p.status),['UNFINISHED','UNSCREENED','UNSCREENED'])
    assert.equal(result.count,3); assert.equal(result.max_length,20); assert.equal(result.final_length,20)
    assert.equal(result.accepted_id,null); assert.equal(result.next_id,'later')
    assert.equal(result.points[0].bits,null); assert.equal(result.points[1].bits,6)
    screen('b-pass','b',18,outcomes(18))
    result=await screenWalkback(db,'runs/c')
    assert.equal(result.accepted_id,'b')
    assert.equal(result.points.find(p=>p.id===result.accepted_id).steps_back,1)
    screen('final-pass','final',20,outcomes(20))
    result=await screenWalkback(db,'runs/c')
    assert.equal(result.accepted_id,'b') // a passing off-chain screen is never accepted
    assert.equal(result.points.some(p=>p.id==='final'),false)
    screen('later-fail','later',17,outcomes(17))
    screen('later-pass','later',20,outcomes(20))
    result=await screenWalkback(db,'runs/c')
    assert.equal(result.accepted_id,'later')
    assert.equal(result.points.at(-1).screens.length,2)
    const slider=await adviceHistory(db,'runs/c')
    assert.deepEqual(slider.history.map(point=>[point.advice_id,point.turn]),[['a',1],['b',2],['later',8]])
    assert.equal(slider.screening.accepted.id,'later')
    assert.equal(slider.screening.accepted.turn,8)
    assert.equal(slider.history[0].screen_status,'UNFINISHED')
    assert.equal(slider.history[1].screens[0].passed,18)
    assert.equal(slider.max_length,20)
    assert.equal(slider.max_score,11)
    assert.deepEqual(slider.history.map(point=>point.best_advice),[11,6,4])
    sqlite.exec('DELETE FROM screen_results; DELETE FROM screen_cells;')
    for (const id of ['a','b','later']) screen(id,id,0,outcomes(0))
    result=await screenWalkback(db,'runs/c')
    assert.equal(result.accepted_id,null); assert.equal(result.next_id,'question')
    assert.equal(result.question,'Original problem')
    screen('question',null,18,outcomes(18))
    result=await screenWalkback(db,'runs/c')
    assert.equal(result.accepted_id,'question'); assert.equal(result.question_screens[0].status,'PASS')
    sqlite.prepare('UPDATE screen_results SET passed=0, all_passed=? WHERE cell_id=?').run(JSON.stringify(outcomes(0)),'question')
    result=await screenWalkback(db,'runs/c')
    assert.equal(result.accepted_id,null); assert.equal(result.next_id,null); assert.equal(result.question_screens[0].status,'FAIL')
    sqlite.prepare('UPDATE screen_results SET passed=20, all_passed=? WHERE cell_id=?').run(JSON.stringify(outcomes(20)),'question')
    sqlite.exec('DELETE FROM test_results; DELETE FROM ts;')
    result=await screenWalkback(db,'runs/c')
    assert.equal(result.count,0); assert.deepEqual(result.points,[]); assert.equal(result.accepted_id,'question')
    assert.equal(await screenWalkback(db,'runs/unknown'),null)
  } finally { sqlite.close() }
})
