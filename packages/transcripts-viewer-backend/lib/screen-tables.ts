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
    screen_cells: '{screen/runs/*/run.json,walkback/runs/*/summary.json}',
    screen_results: '{screen,walkback}/runs/*/summary.json',
    screen_files: `${sample}/{generation.json,tests.json,transcripts/**/*.jsonl}`,
  }
  const sources: Record<string, TableDef['onFile']> = {
    screen_cells: path => {
      const record = read(path), id = relative(root, dirname(path))
      if (record.history) return record.history.map((_step: unknown, position: number) => ({
        id: `${id}#history/${position}`, run_id: `runs/${record.source_run}`, effort: 'medium',
      }))
      return [{id, run_id: `runs/${record.params['source-run']}`, effort: record.params.effort}]
    },
    screen_results: path => {
      const summary = read(path), id = relative(root, dirname(path))
      const result = (step: typeof summary, cell_id: string, effort: string) => ({
        cell_id, advice_id: step.input === 'question' || step.advice === 'question' ? null : `runs/${summary.source_run}/${step.advice}`,
        effort, all_passed: JSON.stringify(step.all_passed), passed: step.passed,
      })
      return summary.history
        ? summary.history.map((step: typeof summary, position: number) => result(step, `${id}#history/${position}`, 'medium'))
        : [result(summary, id, summary.effort)]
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
    .map(table => ({...table, glob: `{${sample}/transcripts/**/*.jsonl,walkback/runs/*/summary.json}`,
      onFile: path => {
        if (!path.endsWith('/summary.json')) return table.onFile!(path)
        const id = relative(root, path)
        if (table.name === 'transcripts') return [{id}]
        // Store every literal line, including the final newline, as a JSON string.
        return readFileSync(path, 'utf8').split('\n').map((line, position) => ({
          transcript_id: id, position, content: JSON.stringify(line),
        }))
      },
    }))]
}
