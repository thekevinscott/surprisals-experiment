const started = performance.now()
const timings = {}
let mark = started
function elapsed(label) {
  const now = performance.now()
  timings[label] = Number((now - mark).toFixed(3))
  console.error(`${label}: ${timings[label]} ms`)
  mark = performance.now()
}
const {DatabaseSync} = await import('node:sqlite')
const {createHash} = await import('node:crypto')
const {realpath} = await import('node:fs/promises')
elapsed('Module import')

const root = process.cwd()
const path = process.env.VIEWER_DB_PATH ?? `/tmp/experiment-dirsql-${createHash('sha256').update(await realpath(root)).digest('hex')}.db`
const db = new DatabaseSync(path,{readOnly:true})
elapsed('Constructor')
const queries = [
  ['runs', 'SELECT COUNT(1) AS runs FROM runs'],
  ['params', 'SELECT run_id, "cap-strategy", "problem-dir" FROM params ORDER BY run_id'],
  ['invocations', 'SELECT run_id, position, started, ended, exit_code FROM invocations ORDER BY run_id, position'],
  ['settings', 'SELECT run_id, u_model, t_model, cap_strategy, t_samples FROM settings ORDER BY run_id'],
]
try {
  const results = []
  for (const [table, sql] of queries) {
    const samples = []
    let rows
    for (let i = 0; i < 10; i++) {
      const start = performance.now()
      rows = db.prepare(sql).all()
      samples.push(performance.now() - start)
    }
    const sorted = [...samples].sort((a, b) => a - b)
    const result = {
      table, sql, rows: rows.length,
      ...(table === 'runs' ? {runs: rows[0].runs} : {}),
      queries: samples.length,
      minMs: sorted[0], maxMs: sorted.at(-1),
      medianMs: (sorted[4] + sorted[5]) / 2,
      meanMs: samples.reduce((sum, value) => sum + value, 0) / samples.length,
      underOneSecond: samples.every(ms => ms < 1000),
    }
    results.push(result)
    if (!result.underOneSecond) process.exitCode = 1
  }
  elapsed('All queries')
  console.log(JSON.stringify(results, null, 2))
  elapsed('Print results')
} finally {
  db.close()
  elapsed('Close')
  console.error(`Total script: ${(performance.now() - started).toFixed(3)} ms`)
}
