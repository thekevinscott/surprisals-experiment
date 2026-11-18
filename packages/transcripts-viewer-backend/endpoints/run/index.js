import {readFile} from 'node:fs/promises'
import {runStatus} from '../../utils/run-status.js'

const sql = await readFile(new URL('./get-run-metadata.sql', import.meta.url), 'utf8')

export async function getRunMetadata(db, id) {
  const [run] = await db.query(sql, [id])
  return run && {...run, status: runStatus(run)}
}

const adviceTrendSql = await readFile(new URL('./get-run-advice-trend.sql', import.meta.url), 'utf8')

const forkExistsSql = await readFile(new URL('./fork-exists.sql', import.meta.url), 'utf8')
const windowExistsSql = await readFile(new URL('../window/window-exists.sql', import.meta.url), 'utf8')

export async function getRunAdviceTrend(db, id, windowId = null, forkId = null, phase = null) {
  if (forkId != null && !(await db.query(forkExistsSql, [forkId])).length) return
  if (windowId != null && !(await db.query(windowExistsSql, [windowId])).length) return
  const [row] = await db.query(adviceTrendSql, [windowId, forkId, phase, id])
  return row && JSON.parse(row.graph)
}

const windowsSql = await readFile(new URL('./get-run-windows.sql', import.meta.url), 'utf8')
const runExistsSql = await readFile(new URL('./run-exists.sql', import.meta.url), 'utf8')

export async function getRunWindows(db, id) {
  if (!(await db.query(runExistsSql, [id])).length) return
  return {windows: await db.query(windowsSql, [id])}
}

const forkSql = await readFile(new URL('./get-run-fork.sql', import.meta.url), 'utf8')

export async function getRunFork(db, id, phase = 'parallel') {
  if (!(await db.query(forkExistsSql, [id])).length) return
  const turns = await db.query(forkSql, [id, phase])
  return {turns: turns.map(turn => ({...turn, samples: JSON.parse(turn.samples)}))}
}
