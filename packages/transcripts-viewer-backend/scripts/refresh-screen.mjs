#!/usr/bin/env node
import {mkdtemp, open, rm, realpath} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {backup, DatabaseSync} from 'node:sqlite'
import {DirSQL} from 'dirsql'
import {screenSchema, screenTables} from '../lib/screen-tables.ts'

const [root, source, destination] = process.argv.slice(2)
if (!root || !source || !destination || resolve(source) === resolve(destination)) {
  throw Error('Usage: refresh-screen.mjs EXPERIMENTS_DIR SOURCE_DB NEW_DB (new path required)')
}
const scratch = await mkdtemp(join(tmpdir(), 'viewer-screen-'))
const shard = join(scratch, 'screen.db')
const directory = await realpath(root)
const tables = screenTables(directory)
const started = performance.now()
try {
  const index = new DirSQL({root: directory, tables, noIgnore: true, persist: true, persistPath: shard})
  await index.ready
  try {
    const failures = await index.scanFailures()
    if (failures.length) throw Error(JSON.stringify(failures))
  } finally { index.close() }
  await (await open(destination, 'wx')).close()
  const original = new DatabaseSync(source, {readOnly:true})
  try { await backup(original, destination) } finally { original.close() }
  const db = new DatabaseSync(destination)
  try {
    db.exec(screenSchema.replaceAll('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS '))
    db.prepare('ATTACH DATABASE ? AS imported').run(shard)
    db.exec('BEGIN')
    try {
      for (const name of ['screen_files', 'screen_results', 'screen_cells']) db.exec(`DELETE FROM main.${name}`)
      db.exec('DELETE FROM main.transcript_rows WHERE transcript_id IN (SELECT id FROM imported.transcripts)')
      for (const table of tables) {
        const columns = db.prepare(`PRAGMA imported.table_info(${table.name})`).all().map(c => `"${c.name}"`).join(', ')
        db.exec(`INSERT OR REPLACE INTO main.${table.name} (${columns}) SELECT ${columns} FROM imported.${table.name}`)
      }
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
    db.exec('DETACH DATABASE imported')
  } finally { db.close() }
  console.log(`Ready: ${destination} (${((performance.now() - started) / 1000).toFixed(2)} s). Restart the viewer with this VIEWER_DB_PATH.`)
} finally { await rm(scratch, {recursive: true, force: true}) }
