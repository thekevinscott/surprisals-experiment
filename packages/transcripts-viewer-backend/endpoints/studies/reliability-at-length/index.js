import {readFile} from 'node:fs/promises'
const sql = await readFile(new URL('./query.sql', import.meta.url), 'utf8')
const chainSql = await readFile(new URL('./chain.sql', import.meta.url), 'utf8')
export async function reliabilityAtLength(db, mode) {
  const [row] = await db.query(mode === 'chain' ? chainSql : sql)
  return JSON.parse(row.result)
}
