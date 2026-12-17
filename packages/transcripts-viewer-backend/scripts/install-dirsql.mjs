import {execFileSync} from 'node:child_process'
import {access,readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const {dirsqlSource:{repository,commit}}=JSON.parse(await readFile(join(root,'package.json'),'utf8'))
const source=join(root,'.dirsql-source')
const run=(command,args,cwd=source)=>execFileSync(command,args,{cwd,stdio:'inherit'})
try {
  await access(source)
} catch (error) {
  if (error.code !== 'ENOENT') throw error
  run('git',['clone','--no-checkout',repository,source],root)
}
run('git',['fetch','--depth','1','origin',commit])
run('git',['checkout','--detach',commit])
const packageRoot=join(source,'packages/ts')
run('pnpm',['install','--frozen-lockfile'],packageRoot)
run('pnpm',['run','build'],packageRoot)
