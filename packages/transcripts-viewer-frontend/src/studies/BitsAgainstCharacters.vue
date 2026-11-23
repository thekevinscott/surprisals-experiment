<script setup>
import {computed, onMounted, onUnmounted, ref} from 'vue'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import {pageReady} from '../composables/pageScroll.js'
import {queryJson} from '../utils/query-json.js'
import {queryError} from '../utils/query-error.js'
const data = ref(null), error = ref('')
const controller = new AbortController()
onMounted(async () => {
  try {data.value = await queryJson('/api/studies/bits-against-characters', controller.signal)}
  catch (e) {error.value = queryError(e, controller.signal)}
  finally {pageReady.value = true}
})
onUnmounted(() => controller.abort())
const number = value => value == null ? '—' : value.toFixed(4)
const domains = computed(() => ['length','bits'].map(key => {
  const values = data.value.scatter.map(p => Math.log2(p[key]))
  const low = Math.min(...values), high = Math.max(...values)
  return [low, high === low ? low + 1 : high]
}))
const position = (value, axis) => (Math.log2(value)-domains.value[axis][0])/(domains.value[axis][1]-domains.value[axis][0])
const x = value => 75 + position(value,0)*805
const y = value => 370 - position(value,1)*340
const ticks = axis => Array.from({length:6},(_,i) => 2 ** (domains.value[axis][0]+i*(domains.value[axis][1]-domains.value[axis][0])/5))
const label = value => value.toLocaleString(undefined,{maximumFractionDigits:1})
</script>
<template>
  <section aria-label="Bits against characters">
    <h2>Bits against characters</h2>
    <p>Within surprisal runs, how tightly does the recorded bit score track advice length? Each scored turn is one observation, including repeated advice. Bits are <code>advices.score</code>, the score recorded and capped by the run; length counts Unicode code points.</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!data">Loading…</p>
    <template v-else>
      <dl class="summary">
        <div><dt>Scored turns / runs</dt><dd>{{ data.summary.turns }} / {{ data.summary.runs }}</dd></div>
        <div><dt>Pooled Spearman ρ</dt><dd>{{ number(data.summary.pooled_rho) }}</dd></div>
        <div><dt>Per-run median ρ</dt><dd>{{ number(data.summary.median_run_rho) }}</dd></div>
        <div><dt>Per-run min / max ρ</dt><dd>{{ number(data.summary.min_run_rho) }} / {{ number(data.summary.max_run_rho) }}</dd></div>
      </dl>
      <p>Spearman correlation uses midranks for ties. {{ data.summary.undefined_run_correlations }} runs have undefined correlation (constant length or score); these are excluded from the run summary.</p>
      <h3>Bits and advice length</h3>
      <p>One point per turn, without thinning or aggregation; points can overlap. Both axes are logarithmic. {{ data.summary.nonpositive_scatter_turns }} turns with nonpositive length or bits are omitted from this chart, but retained in correlations.</p>
      <svg v-if="data.scatter.length" viewBox="0 0 930 425" role="img" aria-label="Recorded bits against advice code points, both logarithmic scales">
        <g v-for="tick in ticks(1)" :key="tick"><line x1="75" x2="880" :y1="y(tick)" :y2="y(tick)"/><text x="67" :y="y(tick)+4" text-anchor="end">{{ label(tick) }}</text></g>
        <text v-for="tick in ticks(0)" :key="tick" :x="x(tick)" y="390" text-anchor="middle">{{ label(tick) }}</text>
        <text x="480" y="417" text-anchor="middle">Advice length in code points (log scale)</text>
        <text transform="translate(16 200) rotate(-90)" text-anchor="middle">Recorded bits (log scale)</text>
        <circle v-for="(point,i) in data.scatter" :key="i" :cx="x(point.length)" :cy="y(point.bits)" r="1.7" class="point"><title>{{ point.length }} code points · {{ number(point.bits) }} bits</title></circle>
      </svg>
      <h3>By length band</h3>
      <p>Half-octave bands are [lower, upper). Percentiles use linear interpolation between ordered observations. {{ data.summary.empty_advice_turns }} empty-advice turns are excluded from bands and bits per character.</p>
      <DataTable :value="data.bands">
        <Column header="Code points"><template #body="{data:row}">[{{ label(row.lower_length) }}, {{ label(row.upper_length) }})</template></Column>
        <Column field="turns" header="Turns"/>
        <Column v-for="column in [{key:'median_bits',label:'Median bits'},{key:'median_bits_per_character',label:'Median bits / character'},{key:'p25_bits_per_character',label:'25th percentile bits / character'},{key:'p75_bits_per_character',label:'75th percentile bits / character'}]" :key="column.key" :field="column.key" :header="column.label"><template #body="{data:row}">{{ number(row[column.key]) }}</template></Column>
      </DataTable>
      <h3>Per run</h3>
      <DataTable :value="data.runs" sort-field="problem" :sort-order="1">
        <Column field="problem" header="Problem" sortable/>
        <Column field="run_id" header="Run" sortable/>
        <Column field="turns" header="Scored turns" sortable/>
        <Column field="rho" header="Spearman ρ" sortable><template #body="{data:row}">{{ number(row.rho) }}</template></Column>
      </DataTable>
    </template>
  </section>
</template>
<style scoped>
.summary{display:flex;flex-wrap:wrap;gap:20px}.summary dt{color:var(--viewer-muted);font-size:13px}.summary dd{margin:4px 0;font-size:20px}p{color:var(--viewer-muted)}svg{display:block;width:100%}svg text{fill:var(--viewer-muted);font:12px sans-serif}svg line{stroke:var(--viewer-border)}.point{fill:light-dark(#d57920,#fb923c);opacity:.3}
</style>
