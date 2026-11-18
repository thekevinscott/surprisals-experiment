import {readFile} from 'node:fs/promises'
import {runStatus} from '../../utils/run-status.js'

const sql = await readFile(new URL('./list-runs.sql', import.meta.url), 'utf8')

export async function runsIndex(db) {
  const rows = await db.query(sql)
  return {rows: rows.map(row => ({...row, status: runStatus(row)}))}
}
