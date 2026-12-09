import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
import {createSSRApp, h} from 'vue'
import {renderToString} from 'vue/server-renderer'
import {readFile} from 'node:fs/promises'
import * as Vue from 'vue'
import {parse, compileScript} from 'vue/compiler-sfc'

test('screen rows show recorded ended-on text and score, or final-first recorded history, with no controls or inferred status', async () => {
  const server = await createServer({configFile:false, optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, ws:false}, plugins:[vue()]})
  try {
    const {default: ScreenRun} = await server.ssrLoadModule('/src/studies/screen/ScreenRun.vue')
    const run = {id:'runs/source', arm:'surprisal', total_turns:80, accepted_ids:['runs/source/advices/earlier'], cells:[], walkbacks:[{
      id:'walkback/runs/cell/summary.json', accepted:{advice_id:'runs/source/advices/earlier',content:'The recorded accepted advice',passed:18,steps_back:3},
      history:[{advice_id:'final',content:'Final advice',passed:17},{advice_id:'earlier',content:'Earlier advice',passed:18}],
    }]}
    const render=()=>renderToString(createSSRApp({render:()=>h(ScreenRun,{run})}))
    let html=await render()
    assert.match(html,/id="screen-run-runs\/source"/)
    assert.match(html,/The recorded accepted advice/); assert.match(html,/18\/20/); assert.match(html,/3 steps back/)
    assert.doesNotMatch(html,/<(?:button|input|select|details)\b|Final advice|Earlier advice|Advice history/)
    assert.match(html, /<header[^>]*class="source-header"[\s\S]*18\/20[\s\S]*3 steps back[\s\S]*<\/header>/)
    assert.equal((html.match(/3 steps back/g) ?? []).length, 1)
    assert.doesNotMatch(html, /<article[\s\S]*3 steps back/)
    run.walkbacks[0].accepted=null; run.accepted_ids=[]
    html=await render()
    assert.ok(html.indexOf('Final advice') < html.indexOf('Earlier advice'))
    assert.match(html,/17\/20/); assert.match(html,/18\/20/)
    assert.doesNotMatch(html,/<(?:button|input|select|details)\b|PASS|FAIL|UNFINISHED|Not yet|steps back|The recorded accepted advice/)
  } finally {await server.close()}
})

test('steps-back chart labels both arms, counts, special buckets and accepted-only medians', async () => {
  const server = await createServer({configFile:false, optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, ws:false}, plugins:[vue()]})
  try {
    const {default: Chart} = await server.ssrLoadModule('/src/studies/screen/StepsBackChart.vue')
    const data={buckets:[{label:'0',characters:3,surprisal:2},{label:'Walking',characters:1,surprisal:0},{label:'Original question',characters:0,surprisal:1}],
      arms:[{arm:'characters',n:4,median:0},{arm:'surprisal',n:3,median:0.5}]}
    const html=await renderToString(createSSRApp({render:()=>h(Chart,{data})}))
    assert.equal((html.match(/<rect /g) ?? []).length,6)
    assert.match(html,/data-arm="characters" data-bucket="0" data-count="3"/)
    assert.match(html,/data-arm="surprisal" data-bucket="Original question" data-count="1"/)
    assert.match(html,/Characters: n=4, median steps back=0/)
    assert.match(html,/Surprisal: n=3, median steps back=0.5/)
    assert.match(html,/median among accepted runs/)
    assert.match(html,/Number of source runs/)
  } finally {await server.close()}
})

test('walk-back cost strip groups unchanged runs and shows all-run means with deterministic dots', async () => {
  const server = await createServer({configFile:false, optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, ws:false}, plugins:[vue()]})
  try {
    const {default: Chart} = await server.ssrLoadModule('/src/studies/screen/WalkbackCostChart.vue')
    const data=[{arm:'characters',n:2,unchanged:1,mean_final:5,mean_accepted:8.5,mean_percent:50,mean_absolute:3.5,
      points:[{run:'runs/a',problem:'0001',steps_back:1,final:7,accepted:14,percent:100,absolute:7},
        {run:'runs/b',problem:'0002',steps_back:0,final:3,accepted:3,percent:0,absolute:0}]},
      {arm:'surprisal',n:1,unchanged:0,mean_final:10,mean_accepted:12,mean_percent:20,mean_absolute:2,
      points:[{run:'runs/c',problem:'0003',steps_back:2,final:10,accepted:12,percent:20,absolute:2}]}]
    const render=()=>renderToString(createSSRApp({render:()=>h(Chart,{data})}))
    const html=await render()
    assert.equal(html,await render())
    assert.equal((html.match(/data-run=/g) ?? []).length,2)
    assert.match(html,/1 unchanged/)
    assert.match(html,/average \+50% \(mean 5 → 9 characters\)/)
    assert.match(html,/average \+20% \(mean 10 → 12 bits\)/)
    assert.match(html,/0001 · runs\/a · 1 steps back · 7 → 14 characters/)
    assert.match(html,/0003 · runs\/c · 2 steps back · 10 → 12 bits/)
    assert.doesNotMatch(html,/median|omitted|score-row|<table/)
    const absolute=await renderToString(createSSRApp({render:()=>h(Chart,{data,absolute:true})}))
    assert.match(absolute,/Cost of the walk-back: absolute change, final vs accepted/)
    assert.equal((absolute.match(/class="row-axis"/g) ?? []).length,2)
    assert.equal((absolute.match(/data-run=/g) ?? []).length,2)
    assert.match(absolute,/1 unchanged/)
    assert.match(absolute,/average \+3.5 characters/)
    assert.match(absolute,/average \+2 bits/)
    assert.match(absolute,/Accepted − final \(characters\)/)
    assert.match(absolute,/Accepted − final \(bits\)/)
    assert.match(absolute,/>\(bits\)<\/tspan>/)
    assert.match(absolute,/>\+6 characters<\/text>/)
    assert.match(absolute,/data-min="-0.35000000000000003" data-max="7.35"/)
    const dotX=(html,run)=>Number(html.match(new RegExp(`data-run="${run}"[^>]*cx="([^"]+)"`))[1])
    assert.ok(Math.abs(dotX(absolute,'runs/a') - (150 + 1235 * 21 / 22)) < 1e-9)
    assert.ok(Math.abs(dotX(absolute,'runs/c') - (150 + 1235 * 21 / 22)) < 1e-9)
    assert.doesNotMatch(absolute,/%/)
    const missing=await renderToString(createSSRApp({render:()=>h(Chart,{absolute:true,data:[{
      arm:'surprisal',n:1,unchanged:0,mean_absolute:null,points:[{absolute:null}],
    }]})}))
    assert.doesNotMatch(missing,/NaN|Infinity|data-run=|average/)
    const zero=await renderToString(createSSRApp({render:()=>h(Chart,{absolute:true,data:[{
      ...data[0],unchanged:1,mean_absolute:0,points:[data[0].points[1]],
    }]})}))
    assert.doesNotMatch(zero,/NaN|Infinity|data-run=/)
    assert.match(zero,/average 0 characters/)
    const negative=await renderToString(createSSRApp({render:()=>h(Chart,{absolute:true,data:[{
      ...data[0],mean_absolute:-7,points:[{...data[0].points[0],absolute:-7}],
    }]})}))
    assert.match(negative,/>-6 characters<\/text>/)
    assert.match(negative,/average -7 characters/)
    const density={arm:'surprisal_density',n:2,unchanged:1,mean_final:1.5,mean_accepted:1.25,mean_percent:-25,mean_absolute:-0.25,
      points:[{run:'runs/c',problem:'0003',steps_back:2,final:1,accepted:0.5,percent:-50,absolute:-0.5},
        {run:'runs/d',problem:'0004',steps_back:1,final:2,accepted:2,percent:0,absolute:0}]}
    for (const absolute of [false,true]) {
      const three=await renderToString(createSSRApp({render:()=>h(Chart,{data:[...data,density],absolute})}))
      assert.match(three,/viewBox="0 0 1400 690"/)
      assert.equal((three.match(/<figure\b/g) ?? []).length,1)
      assert.equal((three.match(/<svg\b/g) ?? []).length,1)
      const baselines=[...three.matchAll(/<line x1="150" x2="1385" y1="(\d+)" y2="\1"/g)].map(match=>Number(match[1]))
      assert.deepEqual(baselines,absolute ? [165,395,625] : [625])
      assert.doesNotMatch(three,/y1="380"|How much higher the accepted advice/)
      assert.equal((three.match(/class="shared-axis"/g) ?? []).length,absolute ? 0 : 1)
      assert.equal((three.match(/class="row-axis"/g) ?? []).length,absolute ? 3 : 0)
      const zeros=[...three.matchAll(/<circle cx="([^"]+)"[^>]*data-unchanged=/g)].map(match=>match[1])
      assert.equal(zeros.length,3)
      if (absolute) {
        assert.ok(Math.abs(Number(zeros[0])-Number(zeros[1])) < 1e-9)
        assert.ok(Math.abs(Number(zeros[0])-Number(zeros[2])) > 1000)
      } else assert.equal(new Set(zeros).size,1)
      assert.match(three,/>\(bits\/char\)<\/tspan>/)
      assert.match(three,/0003 · runs\/c · 2 steps back · 1.00 → 0.50 bits\/char/)
      assert.match(three,absolute ? /average -0.25 bits\/char \(mean 1.50 → 1.25 bits\/char\)/ : /average -25% \(mean 1.50 → 1.25 bits\/char\)/)
      const row=three.slice(three.indexOf('data-arm="surprisal_density"'))
      assert.match(row,/1 unchanged/)
      assert.equal((row.match(/data-run=/g) ?? []).length,1)
      assert.match(three,absolute ? />0.00 bits\/char<\/text>/ : />-50%<\/text>/)
      assert.match(three,absolute ? /data-min="-0.525" data-max="0.025"/ : /data-min="-57.5" data-max="107.5"/)
      assert.doesNotMatch(row,/\+-|NaN|Infinity|\(length\)/)
      assert.ok(Math.abs(dotX(row,'runs/c') - (150 + 1235 / 22)) < 1e-9)
      const missingDensity=await renderToString(createSSRApp({render:()=>h(Chart,{absolute,data:[{
        ...density,mean_final:null,mean_accepted:null,mean_absolute:null,mean_percent:null,
        points:[{...density.points[0],final:null,accepted:null,absolute:null,percent:null}],
      }]})}))
      assert.doesNotMatch(missingDensity,/data-run=|average|NaN|Infinity/)
    }
  } finally {await server.close()}
})

for (const mode of ['percent','absolute','density-percent','density-absolute']) test(`cost dots (${mode}) show advice on hover/focus and jump with a delayed, repeatable fade`, async () => {
  const absolute=mode.endsWith('absolute'), density=mode.startsWith('density')
  const source=await readFile(new URL('../src/studies/screen/WalkbackCostChart.vue',import.meta.url),'utf8')
  const {descriptor}=parse(source)
  const compiled=compileScript(descriptor,{id:'dot-jump-test',inlineTemplate:true}).content
    .replace(/import \{([^}]+)\} from ["']vue["'];?/g,(_,names)=>`const {${names.replace(/\bas\b/g,':')}} = Vue`)
    .replace('export default','return')
  const Chart=new Function('Vue',compiled)(Vue)
  const point={run:'runs/target',problem:'0001',steps_back:1,final:7,accepted:14,percent:100,absolute:7,final_advice:'line one\n\nline two',accepted_advice:'  earlier <advice>\nlast line'}
  const render=Chart.setup({absolute,data:[{arm:density?'surprisal_density':'characters',n:2,unchanged:1,mean_final:5,mean_accepted:8.5,mean_percent:50,mean_absolute:3.5,
    points:[point,{...point,run:'runs/unchanged',percent:0,absolute:0}]}]},{expose(){}})
  const nodes=[]
  const visit=node=>{
    if (Array.isArray(node)) return node.forEach(visit)
    if (!node || typeof node!=='object') return
    nodes.push(node); visit(node.children)
  }
  visit(render({},[]))
  const dot=nodes.find(node=>node.props?.['data-run']===point.run)
  const unchanged=nodes.find(node=>node.props?.['data-unchanged']===1)
  assert.equal(dot.props.role,'button'); assert.equal(dot.props.tabindex,'0')
  assert.equal(unchanged.props.onClick,undefined); assert.equal(unchanged.props.tabindex,undefined)
  const scrolls=[],highlights=[]
  let cancelled=0,animation,offset=0
  const cell={scrollIntoView:options=>{scrolls.push(options); offset=0},getAnimations:()=>animation?[animation]:[],
    getBoundingClientRect:()=>({top:200+offset,bottom:400+offset}),
    animate:(frames,options)=>{highlights.push({frames,options}); animation={cancel:()=>cancelled++}}}
  const previousWindow=globalThis.window
  globalThis.window={innerWidth:800,innerHeight:600}
  const previousDocument=globalThis.document
  const previousRequestFrame=globalThis.requestAnimationFrame
  const previousCancelFrame=globalThis.cancelAnimationFrame
  const pendingFrames=new Map()
  let frameId=0
  globalThis.requestAnimationFrame=callback=>{pendingFrames.set(++frameId,callback); return frameId}
  globalThis.cancelAnimationFrame=id=>pendingFrames.delete(id)
  const frame=now=>{
    const callbacks=[...pendingFrames.values()]
    pendingFrames.clear()
    callbacks.forEach(callback=>callback(now))
  }
  const settle=()=>{
    const before=highlights.length
    frame(0); frame(60)
    offset=100
    frame(100); frame(200)
    assert.equal(highlights.length,before,'row movement resets the stable interval')
    frame(220)
    assert.equal(highlights.length,before+1,'highlight after 120 ms of stable position')
    offset=150
    frame(500)
    assert.equal(offset,0,'later row movement is still re-centered')
    frame(1000)
    frame(2000)
    assert.equal(highlights.length,before+1,'later movement does not restart the fade')
    assert.equal(pendingFrames.size,0)
  }
  globalThis.document={getElementById:id=>{
    assert.equal(id,'screen-run-runs/target')
    return {closest:selector=>{assert.equal(selector,'td'); return cell}}
  }}
  try {
    const popupNode=()=>{
      nodes.length=0; visit(render({},[]))
      return nodes.find(node=>node.props?.role==='tooltip')
    }
    assert.equal(popupNode(),undefined)
    assert.equal(unchanged.props.onMouseenter,undefined)
    assert.equal(unchanged.props.onFocus,undefined)
    assert.equal(dot.children,null,'individual dots have no native title')
    const event={currentTarget:{getBoundingClientRect:()=>({right:795,bottom:590})}}
    const shown=dot.props.onMouseenter(event)
    popupNode().props.ref.value={getBoundingClientRect:()=>({width:440,height:200})}
    await shown
    const popup=popupNode()
    assert.deepEqual(popup.props.style,{left:'352px',top:'392px'})
    const html=await renderToString(createSSRApp({render:()=>popup}))
    assert.match(html,absolute ? (density ? /0001 · runs\/target · 1 steps back · \+7.00 bits\/char/ : /0001 · runs\/target · 1 steps back · \+7 characters/) : /0001 · runs\/target · 1 steps back · \+100%/)
    assert.equal(popup.props.id,absolute ? 'walkback-absolute-popup' : 'walkback-cost-popup')
    assert.match(html,density ? /Final · 7.00 bits\/char/ : /Final · 7 characters/)
    assert.match(html,density ? /Accepted · 14.00 bits\/char/ : /Accepted · 14 characters/)
    assert.match(html,/<pre>line one\n\nline two<\/pre>/)
    assert.match(html,/<pre>  earlier &lt;advice&gt;\nlast line<\/pre>/)
    dot.props.onMouseleave()
    assert.equal(popupNode(),undefined)
    await dot.props.onFocus(event)
    assert.ok(popupNode())
    dot.props.onBlur()
    assert.equal(popupNode(),undefined)
    dot.props.onClick()
    dot.props.onClick()
    assert.equal(pendingFrames.size,1,'a new click replaces the pending jump')
    settle()
    dot.props.onClick()
    settle()
    let prevented=0
    for (const key of ['Enter',' ']) {
      for (const handler of dot.props.onKeydown) handler({key,preventDefault(){prevented++}})
      settle()
    }
    assert.equal(prevented,2)
    assert.deepEqual(scrolls,Array(37).fill({behavior:'instant',block:'center'}))
    assert.equal(cancelled,3)
    assert.deepEqual(highlights,Array(4).fill({frames:[{backgroundColor:'#fef08a'},{backgroundColor:'transparent'}],options:{duration:2000,easing:'ease-out'}}))
  } finally {
    if (previousWindow===undefined) delete globalThis.window
    else globalThis.window=previousWindow
    if (previousDocument===undefined) delete globalThis.document
    else globalThis.document=previousDocument
    if (previousRequestFrame===undefined) delete globalThis.requestAnimationFrame
    else globalThis.requestAnimationFrame=previousRequestFrame
    if (previousCancelFrame===undefined) delete globalThis.cancelAnimationFrame
    else globalThis.cancelAnimationFrame=previousCancelFrame
  }
})
