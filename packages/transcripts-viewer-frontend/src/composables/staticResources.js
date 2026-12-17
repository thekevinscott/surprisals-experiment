// The live and static viewers share every component and API response shape.
// Static resources are immutable gzip members, addressed by byte range on HF.
export const isStatic = import.meta.env?.VITE_STATIC_VIEWER === 'true'
const base = import.meta.env?.BASE_URL ?? '/'
const nativeFetch = (...args) => globalThis.fetch(...args)
let snapshotPromise
const shards = new Map()
export function canonical(url) {
  const parsed = new URL(url, 'http://viewer.local')
  parsed.searchParams.sort()
  return parsed.pathname + parsed.search
}
export function shardName(url) {
  const decoded = decodeURIComponent(new URL(url, 'http://viewer.local').pathname)
  if(decoded.startsWith('/api/studies/'))return 'global'
  const id=decodeURIComponent(new URL(url, 'http://viewer.local').pathname.split('/').slice(3).join('/'))
  return /^runs\/([^/]+)/.exec(id)?.[1] ?? 'global'
}
async function jsonFile(url, signal) {
  const response = await nativeFetch(url, {signal})
  if (!response.ok) throw Error(`HTTP ${response.status}: ${url}`)
  if (url.endsWith('.gz')) return JSON.parse(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text())
  return response.json()
}
async function snapshot(signal) {
  snapshotPromise ??= jsonFile(`${base}snapshot.json`).catch(error=>{snapshotPromise=undefined;throw error})
  signal?.throwIfAborted()
  return snapshotPromise
}
async function shard(name, config, signal) {
  if (!config.shards.includes(name)) throw Object.assign(Error('Not in this snapshot'), {status:404})
  if (!shards.has(name)) {
    const pending = jsonFile(`${config.base}/${name}.json.gz`).catch(error=>{shards.delete(name);throw error})
    shards.set(name,pending)
    if (shards.size>4) shards.delete(shards.keys().next().value)
  }
  signal?.throwIfAborted()
  return shards.get(name)
}
export async function rangeBytes(url, offset, size, signal, fetcher=nativeFetch) {
  if (!size) return new Uint8Array()
  const end = offset+size-1
  // HF/CDN caches must distinguish different Range requests for the same blob.
  const response = await fetcher(`${url}?range=${offset}-${end}`, {signal,headers:{Range:`bytes=${offset}-${end}`}})
  if (!response.ok) throw Error(`HTTP ${response.status}: source data unavailable`)
  if (response.status!==206 || response.headers.get('content-range')?.split('/')[0]!==`bytes ${offset}-${end}`) {
    await response.body?.cancel()
    throw Error('The source server did not return the requested byte range')
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if(bytes.length!==size)throw Error('Incomplete source range')
  return bytes
}
async function unpack(config, name, descriptor, signal) {
  const bytes = await rangeBytes(`${config.base}/${name}.bin`, descriptor[0], descriptor[1], signal)
  return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text())
}
export function chunk(text,start=0) {
  // SQLite substr/length count Unicode code points, not JavaScript UTF-16 units.
  if(text==null)return {content:null,total:null,next:null}
  const chars=Array.from(text),content=chars.slice(start,start+32768).join('')
  return {content,total:chars.length,next:start+Array.from(content).length}
}
export async function staticValue(url, config, index, read, options={}) {
  const parsed=new URL(url,'http://viewer.local'),parts=parsed.pathname.split('/').filter(Boolean)
  const id=decodeURIComponent(parts[2]??''),kind=parts[1],start=Number(parsed.searchParams.get('start')??0)
  if(['files','tests','problems'].includes(kind)&&(!Number.isSafeInteger(start)||start<0))throw Object.assign(Error('Invalid content offset'),{status:400})
  if(kind==='transcripts') {
    if(!parsed.searchParams.has('start_inclusive')||!parsed.searchParams.has('end_inclusive'))throw Object.assign(Error('Missing transcript range'),{status:400})
    const descriptor=index.transcripts[id]
    if(descriptor==null)throw Object.assign(Error('Transcript not found'),{status:404})
    const metadata=await read(descriptor)
    const first=Number(parsed.searchParams.get('start_inclusive')),last=Number(parsed.searchParams.get('end_inclusive'))
    const contentStart=Number(parsed.searchParams.get('content_start')??0)
    if(![first,last,contentStart].every(v=>Number.isSafeInteger(v)&&v>=0)||last<first)throw Object.assign(Error('Invalid transcript range'),{status:400})
    const rows=[]
    for(let position=first;position<=last&&position<metadata.total;position++){
      const text=await read(metadata.records[position]),part=chunk(text,contentStart)
      rows.push({position,content:part.content,content_length:part.total,next:part.next})
    }
    const {records,...info}=metadata
    return {...info,rows}
  }
  if(kind==='files'){
    const descriptor=index.files[id]
    if(descriptor==null)throw Object.assign(Error('File not found'),{status:404})
    return {id,...chunk(await read(descriptor),start)}
  }
  if(kind==='tests'){
    const hash=id.lastIndexOf('#'),file=id.slice(0,hash),test=id.slice(hash+1)
    const descriptor=index.tests[file]
    const row=descriptor&&(await read(descriptor))[test]
    if(!row)throw Object.assign(Error('Test not found'),{status:404})
    const stdout=chunk(row.stdout,start),stderr=chunk(row.stderr,start)
    return {...row,stdout:stdout.content,stderr:stderr.content,total:Math.max(stdout.total,stderr.total),next:start+32768}
  }
  if(kind==='problems'){
    const file=parsed.searchParams.get('file')??'question.txt',descriptor=index.problems[`${id}/${file}`]
    if(descriptor==null)throw Object.assign(Error('Problem not found'),{status:404})
    return chunk(await read(descriptor),start)
  }
  if(parsed.pathname.startsWith('/api/studies/guess-the-arm/')) {
    const key=`viewer-study:${config.version}:${config.sourceRevision}`
    const saved=JSON.parse(localStorage.getItem(key)??'{}')
    if(parsed.pathname.endsWith('/responses')) {
      const answer=JSON.parse(options.body)
      const items=await read(index.resources['/api/studies/guess-the-arm/items'])
      if(!items.items.some(item=>item.item_id===answer.item_id)||!['characters','surprisal'].includes(answer.guess)||typeof answer.note!=='string')throw Object.assign(Error('Invalid answer'),{status:400})
      saved[answer.item_id]={guess:answer.guess,note:answer.note}
      localStorage.setItem(key,JSON.stringify(saved))
      return {saved:true}
    }
    const value=await read(index.resources[parsed.pathname])
    value.items=value.items.map(item=>({...item,...saved[item.item_id]}))
    if(value.totals){
      for(const item of value.items)item.correct=item.guess==null?null:item.guess===item.arm
      value.totals=value.totals.map(total=>{
        const items=value.items.filter(item=>total.arm==='overall'||item.arm===total.arm)
        const answered=items.filter(item=>item.guess!=null).length,correct=items.filter(item=>item.correct===true).length
        return {...total,answered,correct,accuracy:answered?correct/answered:null}
      })
    }
    return value
  }
  const descriptor=index.resources[canonical(url)]
  if(descriptor==null)throw Object.assign(Error('Resource not found in this snapshot'),{status:404})
  return read(descriptor)
}
export async function viewerFetch(url, options={}) {
  if(!isStatic || !String(url).startsWith('/api/'))return nativeFetch(url,options)
  try{
    const config=await snapshot(options.signal),name=shardName(url),index=await shard(name,config,options.signal)
    const value=await staticValue(url,config,index,descriptor=>unpack(config,name,descriptor,options.signal),options)
    return Response.json(value)
  }catch(error){
    if(options.signal?.aborted)throw error
    return Response.json({error:error.message},{status:error.status??502})
  }
}
