import {howChainsCompress} from './endpoints/studies/how-chains-compress/index.js'
import {screen, screenSample} from './endpoints/studies/screen/index.js'
import {textFeatures} from './endpoints/studies/text-features/index.js'
import {bitsAgainstCharacters} from './endpoints/studies/bits-against-characters/index.js'
import {reliabilityAtLength} from './endpoints/studies/reliability-at-length/index.js'
import {registerStudy} from './endpoints/studies/guess-the-arm/index.js'
import {graph as window_bests} from './endpoints/graphs/window-bests/index.js'
import {graph as difficulty} from './endpoints/graphs/difficulty/index.js'
import {graph as improvements} from './endpoints/graphs/improvements/index.js'
import {graph as advice_surprisal} from './endpoints/graphs/advice-surprisal/index.js'
import {graph as advice_characters} from './endpoints/graphs/advice-characters/index.js'
import {getSample, getSampleAsset} from './endpoints/samples/index.js'
import Fastify from 'fastify'
import {getTranscript} from './endpoints/transcripts/index.js'
import {getAdvice} from './endpoints/advices/index.js'
import {getWindowForks} from './endpoints/window/index.js'
import {getRunMetadata, getRunAdviceTrend, getRunWindows, getRunFork} from './endpoints/run/index.js'
import {getProblem} from './endpoints/problems/index.js'
import {adviceIndex, adviceHistory} from './endpoints/advice-index/index.js'
import {runsIndex} from './endpoints/runs/index.js'
import {createDatabase} from './lib/experiment-database.ts'

export function createApi(directory, database) {
  const app=Fastify({routerOptions:{maxParamLength:4096}})
  let db = database
  app.addHook('onReady',async()=>{db ??= await createDatabase(directory,process.env.INITALIZE,process.env.VIEWER_DB_PATH)})
  app.addHook('onClose',async()=>{await db?.close()})
  app.addHook('onRequest',async(_request,reply)=>{reply.header('Cache-Control','no-store')})
  app.get('/api/transcripts/:id', {
    schema: {querystring: {
      type: 'object', required: ['start_inclusive', 'end_inclusive'],
      properties: {
        content_start: {type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER, default: 0, description: 'Zero-based character offset within each original row; chunks are at most 32768 characters'},
        start_inclusive: {type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER, description: 'Zero-based first row, inclusive'},
        end_inclusive: {type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER, description: 'Zero-based last row, inclusive'},
      },
    }},
  }, async (request, reply) => {
    const transcript = await getTranscript(db, request.params.id, request.query.start_inclusive, request.query.end_inclusive, request.query.content_start)
    return transcript ?? reply.code(404).send({error: 'Transcript not found'})
  })
  app.get('/api/samples/:id', request => getSample(db, request.params.id))
  for (const kind of ['files', 'tests']) app.get(`/api/${kind}/:id`, {
    schema: {querystring: {type:'object', properties:{start:{type:'integer', minimum:0, maximum:Number.MAX_SAFE_INTEGER, default:0}}}},
  }, async (request, reply) => (await getSampleAsset(db, request.params.id, request.query.start, kind)) ?? reply.code(404).send({error:'Not found'}))
  app.get('/api/graphs/advice-characters', () => advice_characters(db))
  app.get('/api/graphs/advice-surprisal', () => advice_surprisal(db))
  app.get('/api/graphs/improvements', () => improvements(db))
  app.get('/api/graphs/difficulty', () => difficulty(db))
  app.get('/api/graphs/window-bests', () => window_bests(db))
  app.get('/api/runs/index',()=>runsIndex(db))
  app.get('/api/runs/:id/metadata',async(request,reply)=>{
    const run=await getRunMetadata(db,request.params.id)
    return run ?? reply.code(404).send({error:'Run not found'})
  })
  app.get('/api/runs/:id/advice-trend',async(request,reply)=>{
    const graph=await getRunAdviceTrend(db,request.params.id)
    return graph ?? reply.code(404).send({error:'Run not found'})
  })
  app.get('/api/windows/:id/advice-trend', async (request, reply) => {
    const id = request.params.id
    const graph = await getRunAdviceTrend(db, id.slice(0, id.lastIndexOf('/windows/')), id)
    return graph ?? reply.code(404).send({error:'Window not found'})
  })
  app.get('/api/forks/:id/advice-trend', async (request, reply) => {
    const id = request.params.id
    const graph = await getRunAdviceTrend(db, id.slice(0, id.lastIndexOf('/windows/')),
      id.slice(0, id.lastIndexOf('/forks/')), id, request.query.phase ?? 'parallel')
    return graph ?? reply.code(404).send({error:'Fork not found'})
  })
  app.get('/api/runs/:id/windows',async(request,reply)=>{
    const windows=await getRunWindows(db,request.params.id)
    return windows ?? reply.code(404).send({error:'Run not found'})
  })
  app.get('/api/forks/:id/get-run-fork',async(request,reply)=>{
    const fork=await getRunFork(db,request.params.id,request.query.phase)
    return fork ?? reply.code(404).send({error:'Fork not found'})
  })
  app.get('/api/windows/:id/forks',async(request,reply)=>{
    const forks=await getWindowForks(db,request.params.id)
    return forks ?? reply.code(404).send({error:'Window not found'})
  })
  app.get('/api/advices/:id',async(request,reply)=>{
    const advice=await getAdvice(db,request.params.id)
    return advice ?? reply.code(404).send({error:'Advice not found'})
  })
  app.get('/api/advice/index',()=>adviceIndex(db))
  app.get('/api/runs/:id/advice-history', request => adviceHistory(db, request.params.id))
  app.get('/api/problems/:id', {schema: {querystring: {
    type: 'object', properties: {
      file: {type: 'string', enum: ['question.txt', 'input_output.json', 'solutions.json'], default: 'question.txt'},
      start: {type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER, default: 0},
    },
  }}}, async(request,reply)=>{
    const problem=await getProblem(db,request.params.id,request.query.file,request.query.start)
    return problem ?? reply.code(404).send({error:'Problem not found'})
  })
  app.get('/api/studies/how-chains-compress', () => howChainsCompress(db, directory))
  app.get('/api/studies/screen', () => screen(db))
  app.get('/api/studies/screen/cells/:cell/samples/:sample', {schema: {params: {
    type: 'object', required: ['cell', 'sample'], properties: {cell: {type: 'string'}, sample: {type: 'integer', minimum: 0, maximum: 19}},
  }}}, request => screenSample(db, request.params.cell, request.params.sample))
  app.get('/api/studies/text-features', {schema: {querystring: {type: 'object', properties: {mode: {type: 'string', enum: ['all', 'short', 'finals', 'finals-points'], default: 'all'}}}}}, request => textFeatures(db, directory, request.query.mode))
  app.get('/api/studies/bits-against-characters', () => bitsAgainstCharacters(db))
  app.get('/api/studies/reliability-at-length', {schema: {querystring: {type: 'object', properties: {mode: {type: 'string', enum: ['all', 'chain'], default: 'all'}}}}}, request => reliabilityAtLength(db, request.query.mode))
  registerStudy(app, () => db, directory)
  return app
}
