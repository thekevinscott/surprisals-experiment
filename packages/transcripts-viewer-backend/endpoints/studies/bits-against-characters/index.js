import {readFile} from 'node:fs/promises'
const sql = await readFile(new URL('./query.sql', import.meta.url), 'utf8')
export async function bitsAgainstCharacters(db) {
  const [row] = await db.query(sql)
  return JSON.parse(row.result)
}
