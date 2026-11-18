import {createDatabase} from '../../lib/experiment-database.ts'

const db = await createDatabase(process.cwd(), undefined, process.env.VIEWER_DB_PATH)
const queries = [
  ['content', 'SELECT id, content FROM advices ORDER BY id LIMIT 10'],
  ['score', 'SELECT COUNT(*) AS advices, MIN(score) AS minimum, MAX(score) AS maximum, AVG(score) AS mean FROM advices'],
  ['tokens', 'SELECT id, json_array_length(tokens) AS token_count, json_extract(tokens, \'$[0]\') AS first_token FROM advices WHERE tokens IS NOT NULL ORDER BY id LIMIT 10'],
]
try {
  const results = []
  for (const [name, sql] of queries) {
    const samples = []
    let rows
    for (let i = 0; i < 10; i++) {
      const start = performance.now()
      rows = await db.query(sql)
      samples.push(performance.now() - start)
    }
    const sorted = [...samples].sort((a, b) => a - b)
    const underOneSecond = samples.every(ms => ms < 1000)
    results.push({name, sql, rows: rows.length, queries: samples.length,
      minMs: sorted[0], maxMs: sorted.at(-1),
      medianMs: (sorted[4] + sorted[5]) / 2,
      meanMs: samples.reduce((sum, ms) => sum + ms, 0) / samples.length,
      underOneSecond})
    if (!underOneSecond) process.exitCode = 1
  }
  console.log(JSON.stringify(results, null, 2))
} finally {
  await db.close()
}
