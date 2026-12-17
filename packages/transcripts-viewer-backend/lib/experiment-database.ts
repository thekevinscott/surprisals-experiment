import {createHash} from 'node:crypto'
import {readFile, realpath} from 'node:fs/promises'
// DirSQL onFile callbacks require synchronous row arrays.
import {readFileSync, existsSync, readdirSync} from 'node:fs'
import {basename, dirname, join, relative, resolve} from 'node:path'
import {DatabaseSync, type SQLInputValue} from 'node:sqlite'
import type {TableDef} from 'dirsql'

const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
const indexes = await readFile(new URL('./indexes.sql', import.meta.url), 'utf8')
import {views} from './views.js'
type Parameters = SQLInputValue[] | Record<string, SQLInputValue>

export async function databasePath(root: string): Promise<string> {
  return `/tmp/experiment-dirsql-${createHash('sha256').update(await realpath(resolve(root))).digest('hex')}.db`
}

// Pass process.env.INITALIZE at the call site. Each call opens exactly one connection.
export async function createDatabase(root: string, initialize?: string, persistedPath?: string, readOnly = false) {
  root = await realpath(resolve(root))
  const persistPath = persistedPath ?? await databasePath(root)
  if (initialize !== '1') {
    const db = new DatabaseSync(persistPath, {readOnly})
    // Reuse SQLite pages across endpoints on this single, fixed database.
    // The default 2 MiB cache repeatedly evicts advice and test-result pages.
    db.exec('PRAGMA cache_size = -262144') // Up to 256 MiB, allocated on demand.
    if (!readOnly) { db.exec(views); db.exec(indexes) }
    return {
      async query(sql: string, params?: Parameters) {
        const statement = db.prepare(sql)
        const rows = Array.isArray(params) ? statement.all(...params)
          : params ? statement.all(params) : statement.all()
        return rows.map(row => ({...row}))
      },
      close() { db.close() },
    }
  }

  const tables = experimentTables(root)
  const {DirSQL} = await import('dirsql')
  const db = new DirSQL({root, tables, noIgnore: true, persist: true, persistPath})
  await db.ready
  return {
    query(sql: string, params?: Parameters) { return db.query(sql, params) },
    close() { db.close() },
  }
}

export function experimentTables(root: string): TableDef[] {
  const runId = (path: string) => relative(root, dirname(path))
  const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
  const id = (path: string) => relative(root, path)
  const parent = (path: string) => dirname(dirname(path))
  const sources: Record<string, TableDef['onFile']> = {
    problems: path => {
      const problemDir = read(path).params?.['problem-dir']
      if (!problemDir) return []
      // Run commands resolve problem-dir from the repository's surprisals_experiment directory.
      const problem = resolve(root, '../../surprisals_experiment', problemDir)
      const text = (name: string | URL) => {
        try { return readFileSync(name instanceof URL ? name : join(problem, name), 'utf8') }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error }
      }
      return [{id: basename(problem), 'question.txt': text('question.txt'),
        'input_output.json': text('input_output.json'), 'solutions.json': text('solutions.json'),
        summary: text(new URL(`./question-summaries/${basename(problem)}.md`, import.meta.url))?.trim() ?? null,
        solution_summary: text(new URL(`./solution-summaries/${basename(problem)}.md`, import.meta.url))?.trim() ?? null}]
    },
    transcripts: path => [{id: id(path)}],
    // A final newline ends the last line; it does not start another.
    transcript_rows: path => readFileSync(path, 'utf8').replace(/\n$/, '').split('\n').map((line, position) => {
      // Keep blank and incomplete lines as JSON strings; never drop a source line.
      let content = line
      try { JSON.parse(line) } catch { content = JSON.stringify(line) }
      return {transcript_id: id(path), position, content}
    }),
    forks: path => {
      const fork = dirname(path)
      return [{id: id(fork), window_id: id(parent(fork)), transcript_id: id(join(fork, 'u/transcript.jsonl')), position: Number(basename(fork))}]
    },
    turns: path => {
      const turn = dirname(path)
      return [{id: id(turn), fork_id: id(parent(turn)), transcript_position: read(path).u_messages ?? null, position: Number(basename(turn))}]
    },
    turn_advice: path => {
      const {advice} = read(path)
      return advice == null ? [] : [{turn_id: id(dirname(path)), advice_id: `${id(path).split('/', 2).join('/')}/${advice}`}]
    },
    ts: path => {
      if ((read(path).exit_code ?? -1) === -1) return []
      const sample = parent(dirname(path))
      const results = readdirSync(join(sample, 'attempts')).flatMap(attempt => {
        const testsPath = join(sample, 'attempts', attempt, 'tests.json')
        if (!existsSync(testsPath)) return []
        const tests = read(testsPath)
        return tests.cases.length ? [Number(tests.all_passed)] : []
      })
      return [{id: id(sample), turn_id: id(parent(sample)), position: Number(basename(sample)),
        passed: results.length ? Math.min(...results) : null}]
    },
    t_attempts: path => {
      const attempt = dirname(path), sample = parent(attempt), generation = read(path)
      return [{id: id(attempt), turn_id: id(parent(sample)), sample: Number(basename(sample)),
        position: Number(basename(attempt)), exit_code: generation.exit_code ?? null,
        timed_out: Number(generation.timed_out ?? false)}]
    },
    files: path => {
      const marker = path.lastIndexOf('/src/')
      // An interrupted attempt may have source files but no generation record.
      if (!existsSync(join(path.slice(0, marker), 'generation.json'))) return []
      return [{id: id(path), attempt_id: id(path.slice(0, marker)), path: path.slice(marker + 5), content: readFileSync(path, 'utf8')}]
    },
    test_results: path => read(path).cases.map((test: {index: number, stdout: string, stderr: string, passed: boolean, status: string}) => ({
      id: `${id(path)}#${test.index}`, t_id: id(parent(dirname(path))), test: test.index,
      stdout: test.stdout, stderr: test.stderr, passed: Number(test.passed), status: test.status,
    })),
    windows: path => [{
      id: relative(root, dirname(path)),
      run_id: relative(root, dirname(dirname(dirname(path)))),
      position: Number(basename(dirname(path))),
    }],
    advices: path => {
      const advice = read(path)
      return [{
        id: id(dirname(path)),
        content: readFileSync(join(dirname(path), 'advice.txt'), 'utf8'),
        score: advice.score ?? null,
        tokens: advice.tokens == null ? null : JSON.stringify(advice.tokens),
      }]
    },
    runs: path => {
      const run = read(path)
      return [{
        id: runId(path),
        command: run.command ?? null,
        created: run.created ?? null,
        ended: run.ended ?? null,
        exit_code: run.exit_code ?? null,
        error: run.error ?? null,
        ended_by: run.ended_by ?? null,
        signal: run.signal ?? null,
        git: run.git == null ? null : JSON.stringify(run.git),
        labnotes_version: run.labnotes_version ?? null,
        labnotes_command: run.labnotes_command ?? null,
        pid: run.pid ?? null,
        pid_created: run.pid_created ?? null,
      }]
    },
    settings: path => {
      const settings = read(path)
      return [{
        run_id: runId(path),
        problem_dir: settings.problem_dir ?? null,
        output: settings.output ?? null,
        u_model: settings.u_model ?? null,
        u_thinking: settings.u_thinking ?? null,
        u_provider: settings.u_provider ?? null,
        t_model: settings.t_model ?? null,
        t_provider: settings.t_provider ?? null,
        cap_strategy: settings.cap_strategy ?? null,
        scorer_base_url: settings.scorer_base_url ?? null,
        scorer_model: settings.scorer_model ?? null,
        t_samples: settings.t_samples ?? null,
        t_pool_size: settings.t_pool_size ?? null,
        t_sample_timeout: settings.t_sample_timeout ?? null,
        t_sample_retries: settings.t_sample_retries ?? null,
        infra_retries: settings.infra_retries ?? null,
        window_forks: settings.window_forks ?? null,
        fork_turns: settings.fork_turns ?? null,
        window_solo_turns: settings.window_solo_turns ?? null,
        max_u_turns: settings.max_u_turns ?? null,
        git_commit: settings.git_commit ?? null,
      }]
    },
    params: path => {
      const params = read(path).params ?? {}
      return [{
        run_id: runId(path),
        'cap-strategy': params['cap-strategy'] ?? null,
        'problem-dir': params['problem-dir'] ?? null,
      }]
    },
    invocations: path => (read(path).invocations ?? []).map((invocation: Record<string, unknown>, position: number) => ({
      run_id: runId(path), position,
      started: invocation.started ?? null,
      ended: invocation.ended ?? null,
      exit_code: invocation.exit_code ?? null,
      ended_by: invocation.ended_by ?? null,
      error: invocation.error ?? null,
      git: invocation.git ?? null,
      dirty: invocation.dirty == null ? null : Number(invocation.dirty),
      patch: invocation.patch ?? null,
      args: invocation.args == null ? null : JSON.stringify(invocation.args),
      labnotes_version: invocation.labnotes_version ?? null,
      labnotes_command: invocation.labnotes_command ?? null,
      stdout: invocation.stdout ?? null,
      stderr: invocation.stderr ?? null,
    })),
  }
  const turn = 'runs/*/windows/*/forks/*/turns/*'
  const globs: Record<string, string> = {
    transcripts: 'runs/*/windows/*/forks/*/{u/transcript.jsonl,turns/*/ts/*/attempts/*/transcripts/**/*.jsonl}',
    transcript_rows: 'runs/*/windows/*/forks/*/{u/transcript.jsonl,turns/*/ts/*/attempts/*/transcripts/**/*.jsonl}',
    problems: 'runs/*/run.json',
    runs: 'runs/*/run.json', params: 'runs/*/run.json', invocations: 'runs/*/run.json',
    settings: 'runs/*/settings.json', advices: 'runs/*/advices/*/advice.json',
    windows: 'runs/*/windows/*/window.json', forks: 'runs/*/windows/*/forks/*/fork.json',
    turns: `${turn}/metadata.json`, turn_advice: `${turn}/metadata.json`,
    ts: `${turn}/ts/*/attempts/*/generation.json`, t_attempts: `${turn}/ts/*/attempts/*/generation.json`,
    test_results: `${turn}/ts/*/attempts/*/tests.json`, files: `${turn}/ts/*/attempts/*/src/**/*`,
  }
  const tables: TableDef[] = schema.split(/\n\s*\n/).filter(ddl => ddl.trim()).map(ddl => {
    const name = ddl.trim().split(/\s+/)[2]
    return {name, ddl, glob: globs[name], onFile: sources[name]}
  })
  tables.push({name: 'best_advices', ddl: `${views}\n${indexes}`, glob: '', onFile: () => []})
  return tables
}
