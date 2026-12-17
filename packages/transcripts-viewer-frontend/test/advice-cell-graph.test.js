import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
import {createSSRApp,h} from 'vue'
import {renderToString} from 'vue/server-renderer'

test('advice table graph uses the slider turns and lengths with absent, accepted, unfinished, and off-series screen results',async()=>{
 const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,ws:false},plugins:[vue()]})
 try{
  const {default:Cell}=await server.ssrLoadModule('/src/components/AdviceCell.vue')
  const history=[{advice_id:'old',turn:1,best_advice:20,length:20,content:'older advice',screens:[],screen_status:'UNSCREENED'},
   {advice_id:'final',turn:70,best_advice:9,length:9,content:'1+~n%⑩ᵈ⁻¹',screens:[],screen_status:'UNSCREENED'}]
  const render=(screening,extra={})=>renderToString(createSSRApp({render:()=>h(Cell,{initialHistory:history,initialSelected:1,initialMaxValue:20,initialScreening:screening,totalTurns:80,label:'Problem 0002 char advice turn',...extra})}))
  let html=await render({accepted_id:null,count:2,next_id:'final',next:{position:1,steps_back:0}})
  assert.match(html,/best passing advice in chars by turn/)
  assert.match(html,/data-turn="1"/);assert.match(html,/data-turn="70"/)
  assert.match(html,/1\+~n%⑩ᵈ⁻¹/);assert.match(html,/Turn 70/)
  assert.match(html,/M20,20 H257\.\d+ V43\.\d+ H292/)
  assert.match(html,/Not yet accepted/)
  assert.doesNotMatch(html,/class="screen-label"/)
  history[0].screens=[{id:'pass',status:'PASS',passed:18},{id:'retry',status:'PASS',passed:18}];history[0].screen_status='PASS'
  history[1].screens=[{id:'partial',status:'UNFINISHED',passed:19}];history[1].screen_status='UNFINISHED'
  const accepted={id:'old',turn:1,steps_back:1,length:20,content:'older advice'}
  html=await render({accepted_id:'old',accepted,final_length:9,count:2})
  assert.match(html,/Accepted = 1 step back from the final · 20 chars vs final’s 9/)
  assert.match(html,/PASS 18\/20/);assert.match(html,/UNFINISHED 19\/20/)
  assert.doesNotMatch(html,/18\/20 · (PASS )?18\/20/)
  assert.match(html,/trajectory-point pass accepted/)
  html=await render({accepted_id:'other',accepted:{...accepted,id:'other',turn:20},final_length:9,count:3})
  assert.match(html,/accepted-outside/);assert.match(html,/outside the best-so-far line/)
  html=await render({accepted_id:null,next_id:null,question_screens:[{status:'FAIL',passed:17}]})
  assert.match(html,/No advice accepted\. Original question screen failed\./)
  assert.doesNotMatch(html,/Not yet accepted/)
  html=await render({accepted_id:null,next_id:'question',question_screens:[{status:'UNFINISHED',passed:17}]})
  assert.match(html,/Not yet accepted/);assert.match(html,/Next to screen = original question/)
  assert.doesNotMatch(html,/question screen failed/)
  html=await render({accepted_id:'final',accepted:{id:'final'},final_length:9},{staticGraph:true,acceptedIds:['old']})
  assert.doesNotMatch(html,/<(?:button|input|select|details)\b/)
  assert.doesNotMatch(html,/Not yet accepted|Next to screen|Accepted =/)
  assert.match(html,/trajectory-point pass accepted/)
  assert.doesNotMatch(html, /Advice history|<text\b/)
  history[0].best_advice=100; history[1].best_advice=25
  html=await render({accepted_id:'other',accepted:{...accepted,id:'other',turn:20,bits:50}}, {surprisal:true,initialMaxValue:100})
  assert.match(html,/best passing advice in bits by turn/)
  assert.match(html,/100 bits/); assert.match(html,/25 bits/)
  assert.match(html,/M20,20 H257\.\d+ V51\.5 H292/)
  assert.match(html,/top:45\.55555555555556%/)
  assert.match(html,/Accepted at turn 20: 50 bits/)
  assert.match(html,/class="axis-label axis-unit"[^>]*>Bits/)
  assert.doesNotMatch(html,/<text\b/)
  html=await render(null,{surprisal:true,initialMaxValue:100,hidePopout:true})
  assert.match(html,/M20,20 H257\.\d+ V51\.5 H292/)
  assert.match(html,/class="axis-label axis-unit"[^>]*>Bits/)
 }finally{await server.close()}
})
