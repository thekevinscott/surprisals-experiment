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
