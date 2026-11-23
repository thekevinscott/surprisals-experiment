import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFile} from 'node:fs/promises'
const sql = await readFile(new URL('./query.sql', import.meta.url), 'utf8')
function fixture() {
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE params(run_id, problem_id, "cap-strategy");
    CREATE TABLE windows(id,run_id,position); CREATE TABLE forks(id,window_id,position);
    CREATE TABLE turns(id,fork_id,position); CREATE TABLE turn_advice(turn_id,advice_id);
    CREATE TABLE advices(id,content); CREATE TABLE ts(id,turn_id,position,passed);`)
  let id = 0
  function turn(problem, arm, text, results) {
    const n = ++id
    db.prepare('INSERT INTO params VALUES (?,?,?)').run(n,problem,arm)
    db.prepare('INSERT INTO windows VALUES (?,?,0)').run(n,n)
    db.prepare('INSERT INTO forks VALUES (?,?,0)').run(n,n)
    db.prepare('INSERT INTO turns VALUES (?,?,0)').run(n,n)
    db.prepare('INSERT INTO turn_advice VALUES (?,?)').run(n,n)
    db.prepare('INSERT INTO advices VALUES (?,?)').run(n,text)
    results.forEach((result,i)=>db.prepare('INSERT INTO ts VALUES (?,?,?,?)').run(`${n}-${i}`,n,i,result))
  }
  return {db, turn, query:()=>JSON.parse(db.prepare(sql).get().result)}
}
test('code-point half-octaves, all runs, paired problems, shared bins, NULL and empty exclusions', () => {
  const {db,turn,query} = fixture()
  try {
    turn('0002','characters','😀a',[1,0,null]) // length 2, bin 2
    turn('0002','characters','ab',[1]) // another run, same problem/arm
    turn('0002','surprisal','ab',[1,1])
    turn('0002','characters','abc',[0]) // bin 3, unshared
    turn('0002','characters','abcd',[0,0,0,0]) // bin 4, shared
    turn('0002','surprisal','abcd',[1,0])
    turn('0002','surprisal','',[null,1])
    turn('0010','characters','a',[1])
    turn('0010','surprisal','abcdefgh',[0]) // no shared bin
    turn('unpaired','characters','a',[0])
    const result = query(), p = result.problems.find(p=>p.problem==='0002')
    assert.equal(result.problems.length,2)
    assert.equal(p.shared_bins,2)
    assert.equal(p.characters_turns,3)
    assert.equal(p.surprisal_turns,2)
    assert.ok(Math.abs(p.characters_rate-1/3)<1e-14)
    assert.equal(p.surprisal_rate,.75)
    assert.ok(Math.abs(p.difference - (1 + .5 - 2/3)/2)<1e-14)
    const c = result.pooled.find(p=>p.arm==='characters' && p.bin===2)
    assert.deepEqual([c.lower_length,c.upper_length,c.turns,c.samples,c.passed],[2,c.upper_length,2,3,2])
    assert.ok(Math.abs(c.upper_length-Math.sqrt(8))<1e-14)
    assert.equal(result.problems.find(p=>p.problem==='0010').difference,null)
    assert.deepEqual(result.excluded,[{arm:'characters',null_samples:1,empty_advice_turns:0},{arm:'surprisal',null_samples:1,empty_advice_turns:1}])
  } finally { db.close() }
})
test('exact two-sided sign test and even median, ties omitted', () => {
  const {db,turn,query} = fixture()
  try {
    for(let i=0;i<6;i++) {turn(String(i),'characters','ab',[i===5?1:0]);turn(String(i),'surprisal','ab',[1])}
    const s=query().summary
    assert.ok(Math.abs(s.mean_difference-5/6)<1e-14)
    assert.deepEqual(s,{problems:6,mean_difference:s.mean_difference,median_difference:1,favour_surprisal:5,favour_characters:0,ties:1,sign_test_p:.0625})
    turn('opposite','characters','ab',[1]);turn('opposite','surprisal','ab',[0])
    assert.equal(query().summary.sign_test_p,.21875) // 2 * (C(6,0)+C(6,1))/64
  } finally {db.close()}
})
test('NULL-only shared bins retain turns but cannot estimate rates; all ties have p=1', () => {
  const {db,turn,query} = fixture()
  try {
    turn('null','characters','ab',[null]);turn('null','surprisal','ab',[1])
    turn('tie','characters','ab',[1]);turn('tie','surprisal','ab',[1])
    const r=query(), p=r.problems.find(p=>p.problem==='null')
    assert.equal(p.shared_bins,1);assert.equal(p.characters_rate,null);assert.equal(p.difference,null)
    assert.equal(r.summary.sign_test_p,1);assert.equal(r.summary.ties,1)
  } finally {db.close()}
})
