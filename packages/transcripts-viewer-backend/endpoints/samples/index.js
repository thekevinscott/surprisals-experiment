import {readFile} from 'node:fs/promises'
const sampleSql = await readFile(new URL('./get-sample.sql', import.meta.url), 'utf8')
const fileSql = await readFile(new URL('./get-file.sql', import.meta.url), 'utf8')
const testSql = await readFile(new URL('./get-test.sql', import.meta.url), 'utf8')
export async function getSample(db, id) {
  const match = /^(.*)\/ts\/(\d+)$/.exec(id)
  if (!match) throw Object.assign(new Error('Invalid sample id'), {statusCode:400})
  const rows = await db.query(sampleSql, {id, turn_id:match[1], sample:Number(match[2])})
  return {attempts: rows.map(row => ({...row, transcripts:JSON.parse(row.transcripts), files:JSON.parse(row.files), tests:JSON.parse(row.tests)}))}
}
export async function getSampleAsset(db, id, start, kind) {
  const [row] = await db.query(kind === 'files' ? fileSql : testSql, {id, start})
  return row
}
