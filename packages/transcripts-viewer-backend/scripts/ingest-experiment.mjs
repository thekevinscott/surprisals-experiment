#!/usr/bin/env node
import {randomUUID} from 'node:crypto'
import {createDatabase, databasePath} from '../lib/experiment-database.ts'

const root = process.cwd()
const started = performance.now()
const path = (await databasePath(root)).replace(/\.db$/, `-${randomUUID()}.db`)
console.log(`Building database: ${path}`)
const db = await createDatabase(root, '1', path)
try {
  console.log(await db.query('SELECT COUNT(1) AS runs FROM runs'))
  console.log(`Database: ${path}`)
  console.log(`Start the viewer with VIEWER_DB_PATH=${path}`)
  console.log(`Ingestion: ${((performance.now() - started) / 1000).toFixed(3)} s`)
} finally {
  await db.close()
}
