<script setup>
import {nextTick,onMounted,onUnmounted,ref} from 'vue'
import CellChart from './CellChart.vue'
import SlidePlot from './SlidePlot.vue'
import {createSlideChartData} from '../graphs.js'
import {queryJson} from '../utils/query-json.js'
import {queryError} from '../utils/query-error.js'
const graphs=[
 {id:'outcomes',title:'Run outcomes over time',x:'Minutes since latest launch',y:'Run (see legend)',caption:'Blue: running; green: exit 0; red: stopped or failed. Running durations are evaluated at query time.'},
 {id:'advice-characters',title:'Advice length over turns · characters',kind:'advice',caption:'Line: best all-samples-passing advice. Dots: all passing scores. Parallel forks share sequential depth.'},
 {id:'advice-surprisal',title:'Advice surprisal over turns · surprisal',kind:'advice',caption:'Line: best all-samples-passing advice in bits. Dots: all passing scores.'},
 {id:'improvements',title:'Turns between improvements · both arms',x:'Turn (sequential depth)',y:'Turns since improvement',caption:'Counts distinct completed depths, resetting at a new best. Hollow: last recorded depth.'},
 {id:'difficulty',title:'Does improvement get harder as advice shrinks?',x:'New best advice (characters / bits)',y:'Turns without improvement',caption:'One dot per improvement after the first. Hollow: completed depths since the latest best, without a new improvement.'},
 {id:'window-bests',title:'Best advice per window',x:'Window',y:'Best advice (% of window 0)',caption:'Per-window minimum, not cumulative. Runs without a positive window-0 best are omitted. Hollow: latest window of an open run.'},
]
const results=ref({}), errors=ref({})
const controller=new AbortController()
onMounted(async()=>{
 // Fetch sequentially so six expensive aggregate queries do not contend for the single DB worker.
 for(const graph of graphs){
  try{
   results.value[graph.id]=createSlideChartData(await queryJson(`/api/graphs/${graph.id}`,controller.signal))
   // Finish this chart’s DOM update before starting the next request’s deadline.
   await nextTick()
  }catch(error){if(controller.signal.aborted)return;errors.value[graph.id]=queryError(error,controller.signal)}
 }
})
onUnmounted(()=>controller.abort())
</script>
<template>
 <div class="slide-graphs">
  <p>Slide graphs, calculated from the current viewer database. These are current runs, not the decks’ historical snapshots. A completed depth has all configured samples tested or exhausted timeout retries.</p>
  <section v-for="graph in graphs" :key="graph.id" :data-graph="graph.id">
   <h2>{{graph.title}}</h2><p>{{graph.caption}}</p>
   <p v-if="errors[graph.id]" role="alert">{{errors[graph.id]}}</p>
   <p v-else-if="!results[graph.id]">Loading…</p>
   <p v-else-if="!results[graph.id].series.length">No data available.</p>
   <CellChart v-else-if="graph.kind==='advice'" :chart-data="results[graph.id]" kind="advice" :state-key="`slides:${graph.id}`" full-width />
   <SlidePlot v-else :data="results[graph.id]" :kind="graph.id" :x-label="graph.x" :y-label="graph.y" />
  </section>
  <p>U time per turn is unavailable: the database does not contain the advice/completion timestamps used by the slides. Historical invocation cohorts are not available here.</p>
 </div>
</template>
<style scoped>
section{padding:16px 0;border-bottom:1px solid var(--viewer-border)} h2{font-size:18px} p{color:var(--viewer-muted);font-size:13px}
</style>
