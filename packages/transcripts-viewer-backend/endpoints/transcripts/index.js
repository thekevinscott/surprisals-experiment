import {readFile} from 'node:fs/promises'
const sql = await readFile(new URL('./get-transcript.sql', import.meta.url), 'utf8')
const metadataSql = await readFile(new URL('./get-transcript-metadata.sql', import.meta.url), 'utf8')
export async function getTranscript(db, id, start_inclusive, end_inclusive, content_start = 0) {
  if (!Number.isSafeInteger(start_inclusive) || start_inclusive < 0 || !Number.isSafeInteger(end_inclusive) || end_inclusive < start_inclusive || !Number.isSafeInteger(content_start) || content_start < 0) {
    throw Object.assign(new Error('start_inclusive and end_inclusive must be non-negative integers with end_inclusive >= start_inclusive'), {statusCode: 400})
  }
  const [metadata] = await db.query(metadataSql, [id])
  if (!metadata) return undefined
  return {...metadata, roles: JSON.parse(metadata.roles), has_reasoning: JSON.parse(metadata.has_reasoning), rows: await db.query(sql, {id, start_inclusive, end_inclusive, content_start})}
}
