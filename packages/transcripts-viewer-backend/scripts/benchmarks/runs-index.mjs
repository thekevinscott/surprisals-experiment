import {readFile} from 'node:fs/promises'
import {createDatabase} from '../../lib/experiment-database.ts'

const db = await createDatabase(process.cwd(), undefined, process.env.VIEWER_DB_PATH)
const queries = [['runs-index', await readFile(new URL('../../endpoints/runs/list-runs.sql', import.meta.url), 'utf8')]]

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
    const under500ms = samples.every(ms => ms < 500)
    results.push({name, sql, rows: rows.length, queries: samples.length,
      minMs: sorted[0], maxMs: sorted.at(-1),
      medianMs: (sorted[4] + sorted[5]) / 2,
      meanMs: samples.reduce((sum, ms) => sum + ms, 0) / samples.length,
      under500ms})
    if (!under500ms) process.exitCode = 1
  }
  console.log(JSON.stringify(results, null, 2))
} finally {
  await db.close()
}
