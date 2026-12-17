import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {experimentTables} from '../lib/experiment-database.ts'

test('sample pass result comes from nonempty attempt test summaries; missing results remain null',async()=>{
 const root=await mkdtemp(join(tmpdir(),'viewer-ts-passed-'))
 try {
  const table=experimentTables(root).find(t=>t.name==='ts')
  assert.match(table.ddl,/passed\s+INTEGER/)
  const sample=join(root,'runs/run/windows/0/forks/0/turns/0/ts/0')
  const attempt=async(position,tests,generation={exit_code:0})=>{
   const dir=join(sample,'attempts',String(position));await mkdir(dir,{recursive:true})
   await writeFile(join(dir,'generation.json'),JSON.stringify(generation))
   if(tests)await writeFile(join(dir,'tests.json'),JSON.stringify(tests))
   return join(dir,'generation.json')
  }
  const path=await attempt(0)
  assert.equal(table.onFile(path)[0].passed,null)
  await attempt(0,{all_passed:true,cases:[]})
  assert.equal(table.onFile(path)[0].passed,null)
  await attempt(0,{all_passed:true,cases:[{passed:true}]})
  assert.equal(table.onFile(path)[0].passed,1)
  await attempt(1,{all_passed:false,cases:[{passed:false}]})
  assert.equal(table.onFile(path)[0].passed,0)
  assert.deepEqual(table.onFile(await attempt(2,null,{timed_out:true})),[])
 }finally{await rm(root,{recursive:true,force:true})}
})
