import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
import {createSSRApp, h} from 'vue'
import {renderToString} from 'vue/server-renderer'
import {createRouter, createMemoryHistory} from 'vue-router'

test('screen rows show the screened advice, all sample actions, and unfinished results without a failure label', async () => {
  const server = await createServer({configFile:false, optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, ws:false}, plugins:[vue()]})
  try {
    const {default: ScreenRun} = await server.ssrLoadModule('/src/studies/screen/ScreenRun.vue')
    const router = createRouter({history:createMemoryHistory(), routes:[{path:'/run/:id', name:'run', component:{render:()=>null}}]})
    const run = {id:'runs/source', arm:'characters', total_turns:80, cells:[{id:'screen/runs/cell', advice_id:'runs/source/advices/earlier', effort:'medium',
      content:'An earlier screened advice', length:26, passed:19, status:'UNFINISHED',
      samples:Array.from({length:20}, (_,position)=>({position,passed:position===19?null:1}))}]}
    const app = createSSRApp({render:()=>h(ScreenRun,{run})})
    app.use(router)
    const html = await renderToString(app)
    assert.match(html,/screen-advice/)
    assert.match(html,/Loading advice history/)
    assert.match(html,/runs\/source advice turn/)
    assert.match(html,/An earlier screened advice/)
    assert.match(html,/26 characters/)
    assert.match(html,/UNFINISHED/)
    assert.match(html,/19\/20/)
    assert.doesNotMatch(html,/>FAIL</)
    assert.match(html,/T19: unfinished/)
    assert.equal((html.match(/transcript and tests/g)??[]).length,20)
    assert.match(html,/runs\/source\/advices\/earlier/)
    assert.match(html,/#?\/run\/runs%2Fsource/)
  } finally {await server.close()}
})
