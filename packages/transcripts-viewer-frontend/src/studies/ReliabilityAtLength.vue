<script setup>
import {computed, onMounted, onUnmounted, ref} from 'vue'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import ProblemModal from '../components/ProblemModal.vue'
import {pageReady} from '../composables/pageScroll.js'
import {queryJson} from '../utils/query-json.js'
import {queryError} from '../utils/query-error.js'
const data = ref(null), error = ref(''), problem = ref(null)
const controller = new AbortController()
onMounted(async () => {
  try {data.value = await queryJson('/api/studies/reliability-at-length', controller.signal)}
  catch (e) {error.value = queryError(e, controller.signal)}
  finally {pageReady.value = true}
})
onUnmounted(() => controller.abort())
const arms = ['characters', 'surprisal']
const colors = ['light-dark(#2563a6, #60a5fa)', 'light-dark(#d57920, #fb923c)']
const percent = value => value == null ? '—' : `${(value * 100).toFixed(2)}%`
const points = arm => data.value.pooled.filter(p => p.arm === arm)
const domain = computed(() => {
  const bins = data.value.pooled.map(p => p.bin)
  return [Math.min(...bins), Math.max(...bins) + 1]
})
const x = bin => 70 + (bin - domain.value[0]) / (domain.value[1] - domain.value[0]) * 820
const y = rate => 270 - rate * 240
const ticks = computed(() => Array.from({length:6}, (_,i) => domain.value[0] + i * (domain.value[1]-domain.value[0])/5))
const path = arm => points(arm).map((p,i,rows) => p.pass_rate == null ? '' : `${!i || rows[i-1].pass_rate == null ? 'M' : 'L'}${x(p.bin+.5)},${y(p.pass_rate)}`).join(' ')
</script>
<template>
  <section aria-label="Reliability at matched length">
    <h2>Reliability at matched length</h2>
    <p>Compare T’s test pass rate for characters and surprisal advice at similar lengths. Each turn contributes one advice text and its T samples with recorded results; lengths are grouped in half-octave bins. Within each problem, only bins containing turns from both arms are compared, with equal weight per shared bin.</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!data">Loading…</p>
    <template v-else>
      <dl class="summary">
        <div><dt>Problems with shared bins</dt><dd>{{ data.summary.problems }}</dd></div>
        <div><dt>Mean difference (surprisal − characters)</dt><dd>{{ data.summary.mean_difference == null ? '—' : (data.summary.mean_difference*100).toFixed(2) + ' pp' }}</dd></div>
        <div><dt>Median difference</dt><dd>{{ data.summary.median_difference == null ? '—' : (data.summary.median_difference*100).toFixed(2) + ' pp' }}</dd></div>
        <div><dt>Favour surprisal / characters / tie</dt><dd>{{ data.summary.favour_surprisal }} / {{ data.summary.favour_characters }} / {{ data.summary.ties }}</dd></div>
        <div><dt>Two-sided sign-test p</dt><dd>{{ data.summary.sign_test_p.toPrecision(4) }}</dd></div>
      </dl>
      <p v-for="row in data.excluded" :key="row.arm">{{ row.arm }}: {{ row.null_samples }} NULL-result samples and {{ row.empty_advice_turns }} empty-advice turns excluded.</p>
      <h3>Pooled pass rates</h3>
      <p>Each point pools all recorded samples in a length bin. This curve is not the equal-bin, per-problem comparison above.</p>
      <svg v-if="data.pooled.length" viewBox="0 0 930 325" role="img" aria-label="Pooled pass rate by advice length, logarithmic scale">
        <g v-for="rate in [0,.2,.4,.6,.8,1]" :key="rate">
          <line x1="70" x2="890" :y1="y(rate)" :y2="y(rate)" />
          <text x="62" :y="y(rate)+4" text-anchor="end">{{ rate }}</text>
        </g>
        <text v-for="tick in ticks" :key="tick" :x="x(tick)" y="290" text-anchor="middle">{{ Math.pow(2,tick/2).toLocaleString(undefined,{maximumFractionDigits:0}) }}</text>
        <text x="480" y="317" text-anchor="middle">Advice length in code points (log scale)</text>
        <text transform="translate(16 155) rotate(-90)" text-anchor="middle">Pass rate</text>
        <g v-for="(arm,i) in arms" :key="arm" :data-arm="arm">
          <path :d="path(arm)" fill="none" :stroke="colors[i]" />
          <template v-for="point in points(arm)" :key="point.bin">
            <circle v-if="point.pass_rate != null" :cx="x(point.bin+.5)" :cy="y(point.pass_rate)" r="4" :fill="colors[i]">
              <title>{{ arm }}: [{{ point.lower_length.toFixed(2) }}, {{ point.upper_length.toFixed(2) }}) code points · {{ point.turns }} turns · {{ point.samples }} samples · {{ percent(point.pass_rate) }}</title>
            </circle>
          </template>
        </g>
      </svg>
      <div class="legend"><span v-for="(arm,i) in arms" :key="arm" :style="{color:colors[i]}">● {{ arm }}</span></div>
      <h3>Per problem</h3>
      <p>Differences are in percentage points. A dash means no shared bin or a shared bin without recorded sample results.</p>
      <DataTable :value="data.problems" sort-field="difference" :sort-order="1">
        <Column field="problem" header="Problem" sortable><template #body="{data:row}"><button class="problem-link" @click="problem=row.problem">{{ row.problem }}</button></template></Column>
        <Column field="shared_bins" header="Shared bins" sortable />
        <Column field="characters_turns" header="Characters turns" sortable />
        <Column field="surprisal_turns" header="Surprisal turns" sortable />
        <Column field="characters_rate" header="Characters pass rate" sortable><template #body="{data:row}">{{ percent(row.characters_rate) }}</template></Column>
        <Column field="surprisal_rate" header="Surprisal pass rate" sortable><template #body="{data:row}">{{ percent(row.surprisal_rate) }}</template></Column>
        <Column field="difference" header="Difference (pp)" sortable><template #body="{data:row}">{{ row.difference == null ? '—' : (row.difference*100).toFixed(2) }}</template></Column>
      </DataTable>
    </template>
    <ProblemModal :problem="problem" @close="problem=null" />
  </section>
</template>
<style scoped>
.problem-link{border:0;padding:0;background:none;color:var(--viewer-link);font:inherit;text-decoration:underline;cursor:pointer}
.summary{display:flex;flex-wrap:wrap;gap:20px}.summary dt{color:var(--viewer-muted);font-size:13px}.summary dd{margin:4px 0;font-size:20px}p{color:var(--viewer-muted)}svg{display:block;width:100%}svg text{fill:var(--viewer-muted);font:12px sans-serif}svg line{stroke:var(--viewer-border)}svg path{stroke-width:2}.legend{display:flex;gap:20px}
</style>
