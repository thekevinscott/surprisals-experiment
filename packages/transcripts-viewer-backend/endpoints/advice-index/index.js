import {readFile} from 'node:fs/promises'

const sql = await readFile(new URL('./list-advice.sql', import.meta.url), 'utf8')

export async function adviceIndex(db) {
  const rows = await db.query(sql)
  return {rows: rows.map(row => ({
    ...row,
    char_samples: JSON.parse(row.char_samples ?? '[]'),
    surprisal_samples: JSON.parse(row.surprisal_samples ?? '[]'),
    char_transcripts: JSON.parse(row.char_transcripts ?? '[]'),
    surprisal_transcripts: JSON.parse(row.surprisal_transcripts ?? '[]'),
    surprisal_tokens: row.surprisal_tokens == null ? null : JSON.parse(row.surprisal_tokens),
  }))}
}

const historySql = await readFile(new URL('./get-advice-history.sql', import.meta.url), 'utf8')

export async function adviceHistory(db, run_id) {
  const [row] = await db.query(historySql, {run_id})
  return {history: JSON.parse(row.history)}
}
