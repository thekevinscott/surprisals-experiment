import {readFileSync, realpathSync} from 'node:fs'
import {dirname, join, relative} from 'node:path'
import type {TableDef} from 'dirsql'
import {experimentTables} from './experiment-database.ts'

export const screenSchema = readFileSync(new URL('./screen-schema.sql', import.meta.url), 'utf8')

// root is the experiments directory, containing both screen/ and surprisal/.
export function screenTables(root: string): TableDef[] {
  root = realpathSync(root)
  const source = join(root, 'surprisal')
  const sample = 'surprisal/runs/*/advices/*/screen/*/ts/*/attempts/*'
  const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
  const globs: Record<string, string> = {
    screen_cells: 'screen/runs/*/run.json',
    screen_results: 'screen/runs/*/summary.json',
    screen_files: `${sample}/{generation.json,tests.json,transcripts/**/*.jsonl}`,
  }
  const sources: Record<string, TableDef['onFile']> = {
    screen_cells: path => {
      const {params} = read(path)
      return [{id: relative(root, dirname(path)), run_id: `runs/${params['source-run']}`, effort: params.effort}]
    },
    screen_results: path => {
      const summary = read(path)
      return [{cell_id: relative(root, dirname(path)), advice_id: `runs/${summary.source_run}/${summary.advice}`,
        effort: summary.effort, all_passed: JSON.stringify(summary.all_passed), passed: summary.passed}]
    },
    screen_files: path => {
      const id = relative(source, path), parts = id.split('/')
      const kind = parts[10] === 'transcripts' ? 'transcript' : parts[10]
      return [{id, advice_id: parts.slice(0, 4).join('/'), effort: parts[5], sample: Number(parts[7]),
        attempt: Number(parts[9]), kind, content: kind === 'transcript' ? null : readFileSync(path, 'utf8')}]
    },
  }
  const tables = screenSchema.trim().split(/\n\s*\n/).map(ddl => {
    const name = ddl.split(/\s+/)[2]
    // These parents already exist in the destination snapshot, outside this ingestion shard.
    return {name, ddl: ddl.replace(/ REFERENCES (runs|advices)\(id\)/g, ''), glob: globs[name], onFile: sources[name]}
  })
  return [...tables, ...experimentTables(source)
    .filter(table => ['transcripts', 'transcript_rows'].includes(table.name))
    .map(table => ({...table, glob: `${sample}/transcripts/**/*.jsonl`}))]
}
