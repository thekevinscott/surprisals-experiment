import {createDatabase} from '../../lib/experiment-database.ts'

const db = await createDatabase(process.cwd(), undefined, process.env.VIEWER_DB_PATH)
const queries = ['forks', 'turns', 'turn_advice', 'ts', 't_attempts', 'files', 'test_results']
  .map(table => [table, `SELECT COUNT(*) AS count FROM ${table}`])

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
    results.push({name, sql, rows: rows.length, count: rows[0].count, queries: samples.length,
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
