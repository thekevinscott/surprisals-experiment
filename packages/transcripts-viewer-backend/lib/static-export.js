import {mkdir, readFile, writeFile, readdir} from 'node:fs/promises'
import {dirname, join} from 'node:path'
import {createApi} from '../server.js'
import {createTranscriptReader} from './transcript-blocks.js'

const encoded = path => path.split('/').map(encodeURIComponent).join('/')

// Only a prepared bank checkout is accepted: every source has a pinned public URL.
// Never resolves local problem paths or embeds transcript/code bodies.
export async function exportStatic(directory, output) {
  const sources = JSON.parse(await readFile(join(directory, 'sources.json'), 'utf8'))
  if (sources.version !== 1) throw Error('Unsupported prepared bank version')
  const app = createApi(directory), transcript = createTranscriptReader()
  const put = async (url, value) => {
    const path = join(output, 'data', `${decodeURIComponent(url)}.json`)
    await mkdir(dirname(path), {recursive: true})
    await writeFile(path, JSON.stringify(value))
  }
  const snapshot = async url => {
    const response = await app.inject(url)
    if (response.statusCode !== 200) throw Error(`Cannot export ${url}: HTTP ${response.statusCode}`)
    const value = response.json()
    await put(url, value)
    return value
  }
  try {
    await put('/snapshot', {version: 1, created: sources.created, dataset: sources.dataset, revision: sources.revision})
    for (const url of ['/api/runs', '/api/runs/index', '/api/runs/costs', '/api/runs/runpod-costs']) await snapshot(url)
    for (const [id, files] of Object.entries(sources.runs)) {
      const root = `/api/runs/${encodeURIComponent(id)}`, run = join(directory, 'runs', id)
      await snapshot(`${root}/summary`)
      await snapshot(`${root}/details`)
      const {diagram} = await snapshot(root)
      for (const window of diagram) for (const fork of window.forks) {
        for (const turn of [...fork.parallel, ...fork.solo]) for (const sample of turn.samples) await snapshot(`${root}/${encoded(sample.source)}`)
      }
      const index = {}, directories = new Set([''])
      for (const [path, url] of Object.entries(files)) {
        if (!/^https:\/\/huggingface\.co\/datasets\/[^/]+\/[^/]+\/resolve\/[a-f0-9]{40}\//.test(url)) throw Error(`Source must use a pinned public Hugging Face URL: ${path}`)
        index[path] = {url}
        for (let parent = dirname(path); parent !== '.'; parent = dirname(parent)) directories.add(parent)
        if (path.endsWith('.jsonl')) {
          const {lines, metadata} = await transcript(join(run, path))
          let offset = 0
          metadata.blocks = metadata.blocks.map((block, i) => {
            const start = offset, end = start + Buffer.byteLength(lines[i])
            offset = end + 1
            return {...block, start, end}
          })
          await put(`${root}/transcripts/${encoded(path)}`, {...metadata, url})
        }
      }
      for (const path of directories) index[path] = {text: (await readdir(join(run, path))).sort().join('\n') + '\n'}
      await put(`${root}/files`, index)
    }
  } finally { await app.close() }
}
