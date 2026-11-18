#!/usr/bin/env node
// Temporary workaround; remove when dirsql #1760 is fixed.
// Build a replacement DB; keep the running viewer's DB untouched.
// Bound DirSQL's ingestion memory by importing one run per child process.
import {DatabaseSync} from 'node:sqlite'
import {copyFile, mkdtemp, rm} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {experimentTables} from '../lib/experiment-database.ts'
const [root, source, destination, run] = process.argv.slice(2)
const names = ['transcripts', 'transcript_rows', 'files']
if (run) {
  const {DirSQL} = await import('dirsql')
  const tables = experimentTables(root).filter(t => t.name !== 'best_advices').map(t => ({...t,
    glob: t.glob.replace('runs/*/', ''),
  }))
  const db = new DirSQL({root: join(root, run), tables, noIgnore: true, persist: true, persistPath: destination})
  await db.ready
  const failures = await db.scanFailures()
  if (failures.length) throw new Error(JSON.stringify(failures))
  db.close()
} else {
  if (!root || !source || !destination || source === destination) throw new Error('Usage: ROOT SOURCE_DB NEW_DB')
  await copyFile(source, destination, 1) // Refuse to overwrite an existing database.
  const db = new DatabaseSync(destination)
  // Match the agreed schema: original lines live only in transcript_rows.
  if (db.prepare('PRAGMA table_info(transcripts)').all().some(c => c.name === 'content')) db.exec('ALTER TABLE transcripts DROP COLUMN content')
  const scratch = await mkdtemp(join(tmpdir(), 'viewer-assets-'))
  try {
    const runs = db.prepare('SELECT id FROM runs ORDER BY id').all()
    for (const [i, {id}] of runs.entries()) {
      const shard = join(scratch, 'run.db')
      await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), root, source, shard, id], {stdio: 'inherit'})
        child.on('error', reject); child.on('exit', code => code === 0 ? resolve() : reject(new Error(`Ingestion failed for ${id}: ${code}`)))
      })
      db.prepare('ATTACH DATABASE ? AS imported').run(shard)
      db.exec('BEGIN')
      try {
        for (const name of names) {
          const columns = db.prepare(`PRAGMA imported.table_info(${name})`).all().map(c => `"${c.name}"`).join(', ')
          db.exec(`INSERT OR REPLACE INTO main.${name} (${columns}) SELECT ${columns} FROM imported.${name}`)
        }
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
      db.exec('DETACH DATABASE imported')
      await rm(shard)
      console.log(`${i + 1}/${runs.length} ${id}`)
    }
    console.log(`Ready: ${destination}`)
  } finally { db.close(); await rm(scratch, {recursive: true, force: true}) }
}
