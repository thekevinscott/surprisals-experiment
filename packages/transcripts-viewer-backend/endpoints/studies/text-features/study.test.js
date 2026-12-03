import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFile} from 'node:fs/promises'
const sql=await readFile(new URL('./query.sql',import.meta.url),'utf8')
test('turn-weighted curves, equally weighted shared bands, Unicode, undefined features and chain source',()=>{
 const db=new DatabaseSync(':memory:')
 db.exec(`CREATE TABLE params(run_id,problem_id,"cap-strategy"); CREATE TABLE windows(id,run_id); CREATE TABLE forks(id,window_id); CREATE TABLE turns(id,fork_id); CREATE TABLE turn_advice(turn_id,advice_id); CREATE TABLE advices(id,content); CREATE TABLE advice_improvements(run_id,turn,advice_id);`)
 const features=[];let id=0
 function turn(problem,arm,text,value,dictionary=null){
  const n=String(++id)
  db.prepare('INSERT INTO params VALUES (?,?,?)').run(n,problem,arm)
  db.prepare('INSERT INTO windows VALUES (?,?)').run(n,n);db.prepare('INSERT INTO forks VALUES (?,?)').run(n,n)
  db.prepare('INSERT INTO turns VALUES (?,?)').run(n,n);db.prepare('INSERT INTO turn_advice VALUES (?,?)').run(n,n)
  db.prepare('INSERT INTO advices VALUES (?,?)').run(n,text);features.push({id:n,non_ascii:value,dictionary})
  return n
 }
 try {
  const chain=turn('0002','characters','😀a',.5,1)
  turn('0002','characters','ab',0,0);turn('0002','surprisal','ab',1,1)
  turn('0002','characters','abcd',0);turn('0002','surprisal','abcd',0)
  turn('0002','surprisal','abcdefgh',1,1)
  turn('0010','characters','ab',0);turn('0010','surprisal','abcdefgh',1)
  turn('empty','characters','',null);turn('empty','surprisal','',null)
  db.prepare('INSERT INTO advice_improvements VALUES (?,?,?)').run(chain,7,chain)
  const r=JSON.parse(db.prepare(sql).get({features:JSON.stringify(features),short_only:0,finals_only:0,finals_points:0}).result)
  const p=r.problems.find(p=>p.problem==='0002'&&p.feature==='non_ascii')
  assert.equal(p.shared_bins,2);assert.equal(p.characters_mean,.125);assert.equal(p.surprisal_mean,.5);assert.equal(p.difference,.375)
  assert.ok(Math.abs(r.pooled.find(p=>p.arm==='characters'&&p.bin===2&&p.feature==='non_ascii').mean-1/6)<1e-14)
  assert.equal(r.problems.find(p=>p.problem==='0010').difference,null)
  assert.equal(r.problems.find(p=>p.problem==='0002'&&p.feature==='dictionary').shared_bins,2)
  assert.equal(r.summary.find(s=>s.feature==='dictionary').mean_difference,null)
  assert.equal(r.empty_advice_turns,2);assert.equal(r.missing_feature_turns,0)
  assert.equal(r.chains[0].turn,7);assert.equal(r.chains[0].length,2);assert.equal(r.chains[0].content,'😀a')
 } finally {db.close()}
})
test('exact two-sided sign test excludes ties',()=>{
 const db=new DatabaseSync(':memory:')
 db.exec(`CREATE TABLE params(run_id,problem_id,"cap-strategy"); CREATE TABLE windows(id,run_id); CREATE TABLE forks(id,window_id); CREATE TABLE turns(id,fork_id); CREATE TABLE turn_advice(turn_id,advice_id); CREATE TABLE advices(id,content); CREATE TABLE advice_improvements(run_id,turn,advice_id);`)
 const features=[]
 for(let i=0;i<6;i++)for(const arm of ['characters','surprisal']){
  const id=`${i}-${arm}`
  db.prepare('INSERT INTO params VALUES (?,?,?)').run(id,String(i),arm)
  for(const table of ['windows','forks','turns','turn_advice'])db.prepare(`INSERT INTO ${table} VALUES (?,?)`).run(id,id)
  db.prepare('INSERT INTO advices VALUES (?,?)').run(id,'ab')
  features.push({id,python:i===5||arm==='surprisal'?1:0})
 }
 try {const r=JSON.parse(db.prepare(sql).get({features:JSON.stringify(features),short_only:0,finals_only:0,finals_points:0}).result)
 assert.equal(r.summary[0].sign_test_p,.0625);assert.equal(r.summary[0].ties,1);assert.equal(r.summary[0].median_difference,1)
 }finally{db.close()}
})
test('short mode excludes length 32, keeps length 31, reports coverage and leaves curves/chains unchanged',()=>{
 const db=new DatabaseSync(':memory:')
 db.exec(`CREATE TABLE params(run_id,problem_id,"cap-strategy"); CREATE TABLE windows(id,run_id); CREATE TABLE forks(id,window_id); CREATE TABLE turns(id,fork_id); CREATE TABLE turn_advice(turn_id,advice_id); CREATE TABLE advices(id,content); CREATE TABLE advice_improvements(run_id,turn,advice_id);`)
 const features=[]
 for(const [problem,length] of [['short',31],['short',32],['long',32]])for(const arm of ['characters','surprisal']){
  const id=`${problem}-${length}-${arm}`
  db.prepare('INSERT INTO params VALUES (?,?,?)').run(id,problem,arm)
  for(const table of ['windows','forks','turns','turn_advice'])db.prepare(`INSERT INTO ${table} VALUES (?,?)`).run(id,id)
  db.prepare('INSERT INTO advices VALUES (?,?)').run(id,'😀'.repeat(length))
  const value=arm==='surprisal'?(length===31?1:0):(length===31?0:1)
  features.push({id,python:value,tokens_per_char:2*value,question_overlap:value,program:value})
 }
 try {
  const query=short_only=>JSON.parse(db.prepare(sql).get({features:JSON.stringify(features),short_only,finals_only:0,finals_points:0}).result)
  const all=query(0),short=query(1),p=short.problems.find(p=>p.problem==='short')
  assert.equal(all.problems.find(p=>p.problem==='short').difference,0)
  assert.equal(p.difference,1);assert.equal(p.shared_bins,1)
  assert.equal(p.characters_turns,1);assert.equal(p.surprisal_turns,1)
  assert.equal(short.problems.find(p=>p.problem==='long').difference,null)
  assert.equal(short.problems.find(p=>p.problem==='long').characters_turns,null)
  assert.equal(short.summary[0].shared_problems,1);assert.equal(short.summary[0].characters_turns,1)
  assert.equal(all.summary[0].shared_problems,2);assert.equal(all.summary[0].characters_turns,3)
  for(const feature of ['python','tokens_per_char','question_overlap','program']){
    const scale=feature==='tokens_per_char'?2:1
    assert.equal(short.problems.find(p=>p.problem==='short'&&p.feature===feature).difference,scale)
    assert.equal(all.problems.find(p=>p.problem==='short'&&p.feature===feature).difference,0)
  }
  assert.deepEqual(short.pooled,all.pooled);assert.deepEqual(short.chains,all.chains)
 } finally {db.close()}
})
test('finals mode counts each run once by its last improvement, pairs across bands, and pools one point per final',()=>{
 const db=new DatabaseSync(':memory:')
 db.exec(`CREATE TABLE params(run_id,problem_id,"cap-strategy"); CREATE TABLE windows(id,run_id); CREATE TABLE forks(id,window_id); CREATE TABLE turns(id,fork_id); CREATE TABLE turn_advice(turn_id,advice_id); CREATE TABLE advices(id,content); CREATE TABLE advice_improvements(run_id,turn,advice_id);`)
 const features=[]
 for(const problem of ['0002','0010'])for(const [arm,texts] of [['characters',['ab','abcd','abcd']],['surprisal',['ab','abcdefgh','abcdefgh']]]){
  const run=`${arm}-${problem}`
  db.prepare('INSERT INTO params VALUES (?,?,?)').run(run,problem,arm)
  db.prepare('INSERT INTO windows VALUES (?,?)').run(run,run);db.prepare('INSERT INTO forks VALUES (?,?)').run(run,run)
  texts.forEach((text,i)=>{
   const turn=`${run}-${i}`,advice=`${run}-${text}`
   db.prepare('INSERT INTO turns VALUES (?,?)').run(turn,run);db.prepare('INSERT INTO turn_advice VALUES (?,?)').run(turn,advice)
   if(i<2){db.prepare('INSERT INTO advices VALUES (?,?)').run(advice,text);db.prepare('INSERT INTO advice_improvements VALUES (?,?,?)').run(run,i+1,advice)
    features.push({id:advice,python:arm==='surprisal'?text.length/8:text.length/4-1})}
  })
 }
 try {
  const query=finals_points=>JSON.parse(db.prepare(sql).get({features:JSON.stringify(features),short_only:0,finals_only:1,finals_points}).result)
  const r=query(1),binned=query(0)
  const p=r.problems[0]
  assert.equal(p.shared_bins,1);assert.equal(p.characters_turns,1);assert.equal(p.surprisal_turns,1)
  assert.equal(p.characters_mean,0);assert.equal(p.surprisal_mean,1);assert.equal(p.difference,1)
  assert.deepEqual(r.pooled.map(p=>[p.arm,p.bin,p.turns]),[['characters',4,1],['characters',4,1],['surprisal',6,1],['surprisal',6,1]])
  assert.deepEqual(binned.pooled.map(p=>[p.arm,p.bin,p.turns]),[['characters',4,2],['surprisal',6,2]]);assert.deepEqual(binned.summary,r.summary)
 } finally {db.close()}
})
