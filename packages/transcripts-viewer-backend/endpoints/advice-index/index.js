import {readFile} from 'node:fs/promises'

const sql = await readFile(new URL('./list-advice.sql', import.meta.url), 'utf8')

export async function adviceIndex(db) {
  const rows = await db.query(sql)
  return {rows: await Promise.all(rows.map(async row => {
    let summary = null
    try {
      summary = (await readFile(new URL(`./question-summaries/${row.problem}.md`, import.meta.url), 'utf8')).trim()
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    return {...row, summary}
  }))}
}

const historySql = await readFile(new URL('./get-advice-history.sql', import.meta.url), 'utf8')

export async function adviceHistory(db, run_id) {
  const [row] = await db.query(historySql, {run_id})
  return {history: JSON.parse(row.history)}
}
