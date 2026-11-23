import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
const sql = await readFile(new URL('./query.sql', import.meta.url), 'utf8')
export async function howChainsCompress(db, directory) {
  const lines = await readFile(join(directory, 'studies/how-chains-compress/steps.jsonl'), 'utf8')
  const steps = `[${lines.trim().split('\n').filter(Boolean).join(',')}]`
  const [row] = await db.query(sql, {steps})
  return JSON.parse(row.result)
}
