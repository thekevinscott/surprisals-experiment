import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFile} from 'node:fs/promises'
const sql=await readFile(new URL('./query.sql',import.meta.url),'utf8')
test('canonical transitions, medians, next-length bands, problem weighting and exact sign tests',()=>{
 const db=new DatabaseSync(':memory:')
 db.exec('CREATE TABLE params(run_id,problem_id,"cap-strategy"); CREATE TABLE advices(id,content); CREATE TABLE advice_improvements(run_id,turn,advice_id);')
 const steps=[]
 for(let i=0;i<6;i++)for(const arm of ['characters','surprisal']){
  const run=`${i}-${arm}`
  db.prepare('INSERT INTO params VALUES (?,?,?)').run(run,String(i),arm)
  for(const [turn,text] of [[1,'abcdef'],[3,'😀a'],[9,'b']]){
   const id=`${run}-${turn}`
   db.prepare('INSERT INTO advices VALUES (?,?)').run(id,text)
   db.prepare('INSERT INTO advice_improvements VALUES (?,?,?)').run(run,turn,id)
   if(turn>1)steps.push({run_id:run,turn,advice_id:id,previous_id:`${run}-${turn===3?1:3}`,
    pure_deletion:i===5||arm==='surprisal'?1:0,kept_share:i===5||arm==='surprisal'?1:turn===3?.5:0,shrink:turn===3?1/3:.5})
  }
 }
 // A run with no transition still counts toward coverage.
 db.prepare('INSERT INTO params VALUES (?,?,?)').run('unused','missing','characters')
 try {
  const r=JSON.parse(db.prepare(sql).get({steps:JSON.stringify(steps)}).result)
  assert.equal(r.empty_next_steps,0)
  assert.equal(r.arms.find(a=>a.arm==='characters').runs,7)
  assert.equal(r.arms.find(a=>a.arm==='characters').steps,12)
  assert.equal(r.arms.find(a=>a.arm==='characters').median_kept_share,.5)
  assert.ok(Math.abs(r.arms.find(a=>a.arm==='characters').median_shrink-(1/3+.5)/2)<1e-14)
  assert.equal(r.pooled.find(a=>a.arm==='surprisal'&&a.bin===2).steps,6)
  assert.ok(Math.abs(r.pooled.find(a=>a.arm==='surprisal'&&a.bin===2).median_shrink-1/3)<1e-14)
  assert.equal(r.problems.find(p=>p.problem==='0').kept_share_difference,.75)
  assert.equal(r.problems.find(p=>p.problem==='missing').kept_share_difference,null)
  for(const summary of r.summary){assert.equal(summary.problems,6);assert.equal(summary.ties,1);assert.equal(summary.sign_test_p,.0625)}
 } finally {db.close()}
})
test('empty next text has no band or kept share; zero previous length has undefined shrink',()=>{
 const db=new DatabaseSync(':memory:')
 db.exec(`CREATE TABLE params(run_id,problem_id,"cap-strategy"); CREATE TABLE advices(id,content);
  INSERT INTO params VALUES ('c','p','characters'),('s','p','surprisal');
  INSERT INTO advices VALUES ('empty',''),('one','a');`)
 const steps=[
  {run_id:'c',turn:2,advice_id:'empty',pure_deletion:1,kept_share:null,shrink:0},
  {run_id:'s',turn:2,advice_id:'one',pure_deletion:0,kept_share:0,shrink:null},
 ]
 try {
  const r=JSON.parse(db.prepare(sql).get({steps:JSON.stringify(steps)}).result)
  assert.equal(r.empty_next_steps,1);assert.equal(r.pooled.length,1)
  assert.equal(r.arms.find(a=>a.arm==='characters').median_kept_share,null)
  assert.equal(r.arms.find(a=>a.arm==='surprisal').median_shrink,null)
  assert.equal(r.summary.find(s=>s.metric==='kept_share').problems,0)
  assert.equal(r.summary.find(s=>s.metric==='kept_share').sign_test_p,1)
 } finally {db.close()}
})
