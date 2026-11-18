import {readFile} from 'node:fs/promises'

const sql = await readFile(new URL('./list-advice.sql', import.meta.url), 'utf8')

export async function adviceIndex(db) {
  return {rows: await db.query(sql)}
}

const historySql = await readFile(new URL('./get-advice-history.sql', import.meta.url), 'utf8')

export async function adviceHistory(db, run_id) {
  const [row] = await db.query(historySql, {run_id})
  return {history: JSON.parse(row.history)}
}
