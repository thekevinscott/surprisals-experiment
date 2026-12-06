import {readFile} from 'node:fs/promises'
const sql = await readFile(new URL('./query.sql', import.meta.url), 'utf8')
const passingSql = await readFile(new URL('../../../../../scripts/post-check/passing_advices.sql', import.meta.url), 'utf8')
export const walkbackSql = (await readFile(new URL('./walkback.sql', import.meta.url), 'utf8')).replace('-- SHARED_PASSING_ADVICES', passingSql)
const sampleSql = await readFile(new URL('./sample.sql', import.meta.url), 'utf8')
export async function screen(db) {
  const [row] = await db.query(sql)
  return JSON.parse(row.result)
}
export async function screenSample(db, cell, sample) {
  const rows = await db.query(sampleSql, {cell, sample})
  return {attempts: rows.map(row => ({...row, generation: JSON.parse(row.generation), transcripts: JSON.parse(row.transcripts)}))}
}

export async function screenWalkback(db, run) {
  const [row] = await db.query(walkbackSql, {run})
  return row ? JSON.parse(row.result) : null
}
