import {readFile} from 'node:fs/promises'

const sql = await readFile(new URL('../run/get-run-window.sql', import.meta.url), 'utf8')
const existsSql = await readFile(new URL('./window-exists.sql', import.meta.url), 'utf8')

export async function getWindowForks(db, id) {
  if (!(await db.query(existsSql, [id])).length) return
  const forks = await db.query(sql, [id])
  return {forks: forks.map(fork => ({...fork, turn_results: JSON.parse(fork.turn_results)}))}
}
