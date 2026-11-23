import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
const sql = await readFile(new URL('./query.sql', import.meta.url), 'utf8')
export async function textFeatures(db, directory, mode = 'all') {
  const lines = await readFile(join(directory, 'studies/text-features/features.jsonl'), 'utf8')
  const features = `[${lines.trim().split('\n').filter(Boolean).join(',')}]`
  const [row] = await db.query(sql, {features, short_only: mode === 'short' ? 1 : 0})
  return JSON.parse(row.result)
}
