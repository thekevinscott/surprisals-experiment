import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFile} from 'node:fs/promises'
const sql = await readFile(new URL('./query.sql', import.meta.url), 'utf8')
function fixture() {
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE params(run_id,problem_id,"cap-strategy"); CREATE TABLE windows(id,run_id,position);
    CREATE TABLE forks(id,window_id,position); CREATE TABLE turns(id,fork_id,position);
    CREATE TABLE turn_advice(turn_id,advice_id); CREATE TABLE advices(id,content,score);`)
  let id=0
  function add(run, text, score, arm='surprisal') {
    const n=++id
    if (!db.prepare('SELECT 1 FROM params WHERE run_id=?').get(run)) db.prepare('INSERT INTO params VALUES (?,?,?)').run(run,run,arm)
    db.prepare('INSERT INTO windows VALUES (?,?,0)').run(n,run)
    db.prepare('INSERT INTO forks VALUES (?,?,0)').run(n,n)
    db.prepare('INSERT INTO turns VALUES (?,?,0)').run(n,n)
    db.prepare('INSERT INTO turn_advice VALUES (?,?)').run(n,n)
    db.prepare('INSERT INTO advices VALUES (?,?,?)').run(n,text,score)
  }
  return {db,add,query:()=>JSON.parse(db.prepare(sql).get().result)}
}
test('midranks for ties, Unicode lengths, recorded scores only, constant ranks',()=>{
  const {db,add,query}=fixture()
  try {
    add('a','😀',1);add('a','a',2);add('a','ab',2)
    add('constant','x',5);add('constant','y',6)
    add('missing','xx',null);add('characters','xxxx',100,'characters')
    const r=query()
    assert.equal(r.summary.turns,5);assert.equal(r.summary.runs,2)
    assert.equal(r.runs[0].rho,.5);assert.equal(r.runs[1].rho,null)
    assert.equal(r.summary.undefined_run_correlations,1)
    assert.equal(r.summary.median_run_rho,.5)
    assert.equal(r.scatter[0].length,1)
  } finally {db.close()}
})
test('interpolated quartiles, even medians, zeros retained in correlations but omitted from log plot',()=>{
  const {db,add,query}=fixture()
  try {
    for(const bits of [0,4,8,12]) add('a','abcd',bits)
    add('a','',0)
    const r=query(), b=r.bands[0]
    assert.equal(r.summary.turns,5);assert.equal(r.summary.nonpositive_scatter_turns,2)
    assert.equal(r.summary.empty_advice_turns,1);assert.equal(r.scatter.length,3)
    assert.ok(Math.abs(b.upper_length-Math.sqrt(32))<1e-12)
    assert.deepEqual(b,{bin:4,turns:4,lower_length:4,upper_length:b.upper_length,median_bits:6,median_bits_per_character:1.5,p25_bits_per_character:.75,p75_bits_per_character:2.25})
  } finally {db.close()}
})
test('empty input returns empty collections and undefined summaries',()=>{
  const {db,query}=fixture()
  try {const r=query();assert.deepEqual(r.bands,[]);assert.deepEqual(r.runs,[]);assert.equal(r.summary.pooled_rho,null)} finally {db.close()}
})
test('per-run extrema and even median preserve opposite rank relationships',()=>{
  const {db,add,query}=fixture()
  try {
    add('increasing','a',1);add('increasing','ab',2);add('increasing','abc',3)
    add('decreasing','a',3);add('decreasing','ab',2);add('decreasing','abc',1)
    const s=query().summary
    assert.equal(s.pooled_rho,0);assert.ok(Math.abs(s.min_run_rho+1)<1e-12)
    assert.ok(Math.abs(s.max_run_rho-1)<1e-12);assert.ok(Math.abs(s.median_run_rho)<1e-12)
  } finally {db.close()}
})
