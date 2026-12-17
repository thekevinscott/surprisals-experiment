<script setup>
import {computed, onMounted, onUnmounted, ref} from 'vue'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import {pageReady} from '../composables/pageScroll.js'
import {queryJson} from '../utils/query-json.js'
import {queryError} from '../utils/query-error.js'
const data=ref(null), error=ref(''), controller=new AbortController()
onMounted(async()=>{
  try {data.value=await queryJson('/api/studies/how-chains-compress',controller.signal)}
  catch(e){if(!controller.signal.aborted)error.value=queryError(e,controller.signal)}
  finally {if(!controller.signal.aborted)pageReady.value=true}
})
onUnmounted(()=>controller.abort())
const arms=['characters','surprisal'], colors=['light-dark(#2563a6, #60a5fa)','light-dark(#d57920, #fb923c)']
const labels={pure_deletion:'Pure-deletion share',kept_share:'Mean kept share'}
const format=n=>n==null?'—':`${(n*100).toFixed(2)}%`
const difference=n=>n==null?'—':`${(n*100).toFixed(2)} pp`
const domain=computed(()=>{const bins=data.value.pooled.map(p=>p.bin);return [Math.min(...bins),Math.max(...bins)+1]})
const x=bin=>70+(bin-domain.value[0])/(domain.value[1]-domain.value[0])*820
const y=value=>270-value*240
const ticks=computed(()=>Array.from({length:6},(_,i)=>domain.value[0]+i*(domain.value[1]-domain.value[0])/5))
const points=arm=>data.value.pooled.filter(p=>p.arm===arm)
const path=(metric,arm)=>points(arm).map((p,i,rows)=>p[metric]==null?'':`${!i||rows[i-1][metric]==null?'M':'L'}${x(p.bin+.5)},${y(p[metric])}`).join(' ')
</script>
<template>
  <section aria-label="How chains compress">
    <h2>How chains compress</h2>
    <p>When a run finds shorter advice, does it trim the old text or rewrite it?</p>
    <p>Each step links consecutive best-so-far advice records using the Advice tab’s chain rule, across all 100 runs. The first record has no previous text and contributes no step. Surprisal improvements can grow in character length; these steps remain included.</p>
    <p v-if="error" role="alert">{{ error }}</p><p v-else-if="!data">Loading…</p>
    <template v-else>
      <p>Kept share is the longest common subsequence of previous and next text, divided by next length. Pure deletion means the next text is a subsequence of the previous text. Shrink is next length / previous length (above 100% means growth). Lengths and subsequences use Unicode code points.</p>
      <p>Empty next texts: {{ data.empty_next_steps }} (no length band or kept share). A zero previous length makes shrink undefined. Undefined values are omitted from means and medians.</p>
      <DataTable :value="data.arms">
        <Column field="arm" header="Arm"/><Column field="runs" header="Runs"/><Column field="steps" header="Steps"/>
        <Column field="pure_deletion" header="Pure-deletion share"><template #body="{data:row}">{{ format(row.pure_deletion) }}</template></Column>
        <Column field="median_kept_share" header="Median kept share"><template #body="{data:row}">{{ format(row.median_kept_share) }}</template></Column>
        <Column field="median_shrink" header="Median shrink"><template #body="{data:row}">{{ format(row.median_shrink) }}</template></Column>
      </DataTable>
      <div class="legend"><span v-for="(arm,i) in arms" :key="arm" :style="{color:colors[i]}">● {{ arm }}</span></div>
      <article v-for="summary in data.summary" :key="summary.metric">
        <h3>{{ labels[summary.metric] }}</h3>
        <p>{{ summary.problems }} problems compared · Mean difference {{ difference(summary.mean_difference) }} · Median {{ difference(summary.median_difference) }} · Higher surprisal / characters / tied: {{ summary.higher_surprisal }} / {{ summary.higher_characters }} / {{ summary.ties }} · Exact two-sided sign-test p = {{ summary.sign_test_p.toPrecision(4) }}</p>
        <svg v-if="data.pooled.length" viewBox="0 0 930 325" role="img" :aria-label="`${labels[summary.metric]} by next advice length, logarithmic scale`">
          <g v-for="rate in [0,.2,.4,.6,.8,1]" :key="rate"><line x1="70" x2="890" :y1="y(rate)" :y2="y(rate)"/><text x="62" :y="y(rate)+4" text-anchor="end">{{ rate }}</text></g>
          <text v-for="tick in ticks" :key="tick" :x="x(tick)" y="290" text-anchor="middle">{{ Math.pow(2,tick/2).toLocaleString(undefined,{maximumFractionDigits:0}) }}</text>
          <text x="480" y="317" text-anchor="middle">Next advice length in code points (log scale)</text>
          <text transform="translate(16 155) rotate(-90)" text-anchor="middle">{{ labels[summary.metric] }}</text>
          <g v-for="(arm,i) in arms" :key="arm"><path :d="path(summary.metric,arm)" fill="none" :stroke="colors[i]"/>
            <template v-for="point in points(arm)" :key="point.bin"><circle v-if="point[summary.metric]!=null" :cx="x(point.bin+.5)" :cy="y(point[summary.metric])" r="4" :fill="colors[i]"><title>{{ arm }} · [{{ Math.pow(2,point.bin/2).toFixed(2) }}, {{ Math.pow(2,(point.bin+1)/2).toFixed(2) }}) code points · {{ point.steps }} steps · {{ labels[summary.metric] }} {{ format(point[summary.metric]) }} · Median kept {{ format(point.median_kept_share) }} · Median shrink {{ format(point.median_shrink) }}</title></circle></template>
          </g>
        </svg>
      </article>
      <h3>By next advice length</h3>
      <DataTable :value="data.pooled"><Column field="arm" header="Arm" sortable/><Column field="bin" header="Length band" sortable><template #body="{data:row}">[{{ Math.pow(2,row.bin/2).toFixed(2) }}, {{ Math.pow(2,(row.bin+1)/2).toFixed(2) }})</template></Column><Column field="steps" header="Steps" sortable/><Column v-for="metric in ['pure_deletion','kept_share','median_kept_share','median_shrink']" :key="metric" :field="metric" :header="({pure_deletion:'Pure-deletion share',kept_share:'Mean kept share',median_kept_share:'Median kept share',median_shrink:'Median shrink'})[metric]" sortable><template #body="{data:row}">{{ format(row[metric]) }}</template></Column></DataTable>
      <h3>Per problem</h3>
      <p>Arm values pool all steps for that problem. Differences are surprisal − characters, without length matching. Sign tests compare problem differences and exclude ties; curves pool steps within half-octave bands of next length.</p>
      <DataTable :value="data.problems"><Column field="problem" header="Problem" sortable/><Column field="characters_steps" header="Characters steps" sortable/><Column field="surprisal_steps" header="Surprisal steps" sortable/>
        <template v-for="metric in ['pure_deletion','kept_share']" :key="metric"><Column v-for="arm in arms" :key="arm" :field="`${arm}_${metric}`" :header="`${arm}: ${labels[metric]}`" sortable><template #body="{data:row}">{{ format(row[`${arm}_${metric}`]) }}</template></Column><Column :field="`${metric}_difference`" :header="`${labels[metric]} difference`" sortable><template #body="{data:row}">{{ difference(row[`${metric}_difference`]) }}</template></Column></template>
      </DataTable>
    </template>
  </section>
</template>
<style scoped>
p{color:var(--viewer-muted)}svg{display:block;width:100%}svg text{fill:var(--viewer-muted);font:12px sans-serif}svg line{stroke:var(--viewer-border)}svg path{stroke-width:2}.legend{display:flex;gap:20px;margin-top:20px}
</style>
