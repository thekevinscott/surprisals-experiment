import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
import {createSSRApp, h} from 'vue'
import {renderToString} from 'vue/server-renderer'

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

test('score-change chart renders separate unit panels, endpoints, run titles and omitted counts', async () => {
  const server = await createServer({configFile:false, optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, ws:false}, plugins:[vue()]})
  try {
    const {default: Chart} = await server.ssrLoadModule('/src/studies/screen/ScoreChangeChart.vue')
    const data=[{arm:'characters',n:1,omitted:2,maximum:31,median_absolute:2,median_relative:2/29,
      rows:[{run:'runs/source',problem:'0001',steps_back:3,final:29,accepted:31,relative_change:2/29}]},
      {arm:'surprisal',n:1,omitted:4,maximum:12,median_absolute:2,median_relative:.2,
      rows:[{run:'runs/other',problem:'0002',steps_back:1,final:10,accepted:12,relative_change:.2}]}]
    const html=await renderToString(createSSRApp({render:()=>h(Chart,{data})}))
    assert.match(html,/29 → 31 \(\+6.9%\)/)
    assert.match(html,/Surprisal \(bits\)/)
    assert.match(html,/median absolute change 2 bits/)
    assert.match(html,/2 runs at 0 steps omitted/)
    assert.match(html,/title="runs\/source"/)
    assert.equal((html.match(/class="score-row"/g) ?? []).length,2)
    assert.equal((html.match(/<line /g) ?? []).length,6)
  } finally {await server.close()}
})
