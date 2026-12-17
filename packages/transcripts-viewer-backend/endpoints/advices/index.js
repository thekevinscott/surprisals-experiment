import {readFile} from 'node:fs/promises'

const sql = await readFile(new URL('./get-advice.sql', import.meta.url), 'utf8')

export async function getAdvice(db, id) {
  const [advice] = await db.query(sql, [id])
  return advice && {...advice, tokens: advice.tokens == null ? null : JSON.parse(advice.tokens)}
}
