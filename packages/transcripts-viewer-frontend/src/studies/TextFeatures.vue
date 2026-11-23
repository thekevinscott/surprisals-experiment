<script setup>
import {computed, onUnmounted, ref, watch} from 'vue'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import {pageReady} from '../composables/pageScroll.js'
import {queryJson} from '../utils/query-json.js'
import {queryError} from '../utils/query-error.js'
const data=ref(null), error=ref(''), mode=ref('all'), loading=ref(true)
let controller
watch(mode, async value=>{
  controller?.abort()
  const request=controller=new AbortController()
  error.value=''
  loading.value=true
  try {
    const result=await queryJson(`/api/studies/text-features?mode=${value}`,request.signal)
    if(!request.signal.aborted)data.value=result
  } catch(e){if(!request.signal.aborted)error.value=queryError(e,request.signal)}
  finally {if(!request.signal.aborted){loading.value=false;pageReady.value=true}}
},{immediate:true})
onUnmounted(()=>controller?.abort())
const labels={non_ascii:'Non-ASCII share',letters:'ASCII letters or spaces',dictionary:'Dictionary-word share',python:'Parses as Python'}
const arms=['characters','surprisal'], colors=['light-dark(#2563a6, #60a5fa)','light-dark(#d57920, #fb923c)']
const format=n=>n==null?'—':`${(n*100).toFixed(2)}%`
const difference=n=>n==null?'—':`${(n*100).toFixed(2)} pp`
const rows=computed(()=>[...new Set(data.value.problems.map(p=>p.problem))].map(problem=>({problem,...data.value.problems.find(p=>p.problem===problem),...Object.fromEntries(data.value.problems.filter(p=>p.problem===problem).map(p=>[p.feature,p.difference]))})))
const domain=computed(()=>{const bins=data.value.pooled.map(p=>p.bin);return [Math.min(...bins),Math.max(...bins)+1]})
const x=bin=>70+(bin-domain.value[0])/(domain.value[1]-domain.value[0])*820
const y=value=>270-value*240
const ticks=computed(()=>Array.from({length:6},(_,i)=>domain.value[0]+i*(domain.value[1]-domain.value[0])/5))
const points=(feature,arm)=>data.value.pooled.filter(p=>p.feature===feature&&p.arm===arm)
const path=(feature,arm)=>points(feature,arm).map((p,i,rows)=>p.mean==null?'':`${!i||rows[i-1].mean==null?'M':'L'}${x(p.bin+.5)},${y(p.mean)}`).join(' ')
</script>
<template>
  <section aria-label="Text features by length">
    <h2>Text features by length</h2>
    <div class="mode-switch">
      <button :aria-pressed="mode==='all'" @click="mode='all'">All shared bands</button>
      <button :aria-pressed="mode==='short'" @click="mode='short'">Short bands only (under 32 characters)</button>
    </div>
    <p>At equal length, does advice differ in kind between arms? Every turn contributes its advice text, including repeated uses, across all paired problems. Length is measured in Unicode code points and grouped in half-octave bands. For each problem, arm means use equal weight over shared bands containing turns from both arms. Positive differences mean higher feature values for surprisal; they do not imply better advice.</p>
    <p v-if="error" role="alert">{{ error }}</p><p v-else-if="!data">Loading…</p>
    <template v-else>
      <p>Non-ASCII counts code points above U+007F. Letter share counts ASCII letters and spaces. Dictionary words are ASCII-letter pieces of at least three letters, lowercased, found in /usr/share/dict/words. Python means compile succeeds and the text contains a newline or =, (, or :.</p>
      <p>{{ data.features.includes('dictionary') ? 'The host dictionary was found.' : 'The host dictionary was absent; dictionary-word share is omitted.' }} Texts without eligible dictionary words have no dictionary share. Missing values are omitted from band means. A problem’s comparison is undefined if any shared band has no measured values for either arm; hover a point for measured and total turns. Empty advice has no length band ({{ data.empty_advice_turns }} turns). Missing feature records: {{ data.missing_feature_turns }} turns.</p>
      <div class="legend"><span v-for="(arm,i) in arms" :key="arm" :style="{color:colors[i]}">● {{ arm }}</span></div>
      <article v-for="summary in data.summary" :key="summary.feature">
        <h3>{{ labels[summary.feature] }}</h3>
        <p v-if="loading">Loading comparison…</p>
        <p v-else>{{ summary.shared_problems }} problems with shared bands · {{ summary.problems }} estimable comparisons · {{ summary.characters_turns }} characters turns / {{ summary.surprisal_turns }} surprisal turns · Mean difference {{ difference(summary.mean_difference) }} · Median {{ difference(summary.median_difference) }} · Higher surprisal / characters / tied: {{ summary.higher_surprisal }} / {{ summary.higher_characters }} / {{ summary.ties }} · Exact two-sided sign-test p = {{ summary.sign_test_p.toPrecision(4) }}</p>
        <svg v-if="data.pooled.length" viewBox="0 0 930 325" role="img" :aria-label="`${labels[summary.feature]} by advice length, logarithmic scale`">
          <g v-for="rate in [0,.2,.4,.6,.8,1]" :key="rate"><line x1="70" x2="890" :y1="y(rate)" :y2="y(rate)"/><text x="62" :y="y(rate)+4" text-anchor="end">{{ rate }}</text></g>
          <text v-for="tick in ticks" :key="tick" :x="x(tick)" y="290" text-anchor="middle">{{ Math.pow(2,tick/2).toLocaleString(undefined,{maximumFractionDigits:0}) }}</text>
          <text x="480" y="317" text-anchor="middle">Advice length in code points (log scale)</text>
          <text transform="translate(16 155) rotate(-90)" text-anchor="middle">Mean feature value</text>
          <g v-for="(arm,i) in arms" :key="arm"><path :d="path(summary.feature,arm)" fill="none" :stroke="colors[i]"/>
            <template v-for="point in points(summary.feature,arm)" :key="point.bin"><circle v-if="point.mean!=null" :cx="x(point.bin+.5)" :cy="y(point.mean)" r="4" :fill="colors[i]"><title>{{ arm }} · [{{ Math.pow(2,point.bin/2).toFixed(2) }}, {{ Math.pow(2,(point.bin+1)/2).toFixed(2) }}) code points · {{ point.turns }} turns, {{ point.measured_turns }} measured · {{ format(point.mean) }}</title></circle></template>
          </g>
        </svg>
      </article>
      <p>Curves pool turns within each band; summaries compare problems with equal weight per shared band. Ties are excluded from the sign test.</p>
      <h3>Per-problem differences (surprisal − characters)</h3>
      <DataTable :value="rows" :loading="loading"><Column field="problem" header="Problem" sortable/><template v-if="mode==='short'"><Column field="shared_bins" header="Shared short bands" sortable/><Column field="characters_turns" header="Characters turns" sortable/><Column field="surprisal_turns" header="Surprisal turns" sortable/></template><Column v-for="feature in data.features" :key="feature" :field="feature" :header="labels[feature]" sortable><template #body="{data:row}">{{ difference(row[feature]) }}</template></Column></DataTable>
      <h3>Chains Kevin has read</h3>
      <p>Best-so-far improvements use the Advice tab’s chain rule and one-based turn numbers. A dash denotes an undefined share.</p>
      <article v-for="chain in data.chains" :key="`${chain.run_id}:${chain.turn}`" class="chain">
        <h4>Problem {{ chain.problem }} · {{ chain.arm }} · Turn {{ chain.turn }} · {{ chain.length }} code points</h4>
        <p><span v-for="feature in data.features" :key="feature">{{ labels[feature] }}: {{ format(chain.features[feature]) }} · </span></p>
        <pre>{{ chain.content }}</pre>
      </article>
    </template>
  </section>
</template>
<style scoped>
.mode-switch{display:flex;gap:8px;margin-bottom:12px}.mode-switch button{padding:8px 12px;cursor:pointer}.mode-switch button[aria-pressed=true]{font-weight:bold;outline:2px solid var(--viewer-link)}
p{color:var(--viewer-muted)}svg{display:block;width:100%}svg text{fill:var(--viewer-muted);font:12px sans-serif}svg line{stroke:var(--viewer-border)}svg path{stroke-width:2}.legend{display:flex;gap:20px}.chain{border-top:1px solid var(--viewer-border);margin-top:20px}pre{white-space:pre-wrap;overflow-wrap:anywhere}
</style>
