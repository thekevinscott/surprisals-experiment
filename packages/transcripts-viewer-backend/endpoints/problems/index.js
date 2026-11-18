import {readFile} from 'node:fs/promises'

const sql = await readFile(new URL('./get-problem.sql', import.meta.url), 'utf8')

export async function getProblem(db, id, file = 'question.txt', start = 0) {
  const [problem] = await db.query(sql, {id, file, start})
  return problem
}
