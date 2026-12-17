<script setup>
import {viewerFetch as fetch} from './composables/staticResources.js'

import HowChainsCompress from './studies/HowChainsCompress.vue'
import TextFeatures from './studies/TextFeatures.vue'
import BitsAgainstCharacters from './studies/BitsAgainstCharacters.vue'
import ReliabilityAtLength from './studies/ReliabilityAtLength.vue'
import Studies from './studies/Studies.vue'
import Screen from './studies/screen/Screen.vue'
import GuessTheArm from './studies/GuessTheArm.vue'
import SlideGraphs from './components/SlideGraphs.vue'
import {queryError} from './utils/query-error.js'
import {computed, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import Tabs from 'primevue/tabs'
import TabList from 'primevue/tablist'
import Tab from 'primevue/tab'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import RunWindows from './components/RunWindows.vue'
import CellChart from './components/CellChart.vue'
import {createRunChartData} from './graphs.js'
import ContentPanel from './components/ContentPanel.vue'
import ProblemModal from './components/ProblemModal.vue'
import AdviceCell from './components/AdviceCell.vue'
import ThemeSelect from './components/ThemeSelect.vue'
import {useJsonQuery} from './composables/queryState.js'
import {pageReady} from './composables/pageScroll.js'

const route = useRoute(), router = useRouter()
const preserveModifiedTabClick = event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) event.stopPropagation()
}
const tab = computed(() => route.meta.run ? 'run' : route.meta.study ? 'studies' : ['graphs', 'advice'].includes(route.name) ? route.name : 'dashboard')
const dashboardSort = useJsonQuery('table:dashboard:sort', {field: null, order: 1})
const adviceSort = useJsonQuery('table:advice:sort', {field: null, order: 1})
const adviceHeights = ref({})
const rowAdviceHeight = row => Math.max(adviceHeights.value[row.char_run_id] ?? 0, adviceHeights.value[row.surprisal_run_id] ?? 0)
const selectedProblem = ref(null)
const graphsExpanded = ref(true), transcriptsExpanded = ref(true)
const runGraph = ref(null), graphLoading = ref(false), graphError = ref('')
const chartData = computed(() => runGraph.value && createRunChartData({charts: {run: runGraph.value}}))
const runMetadata = ref(null)
const rows = ref([]), loading = ref(true), error = ref('')
const formatDuration = seconds => seconds == null ? '—' : `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m ${Math.floor(seconds % 60)}s`
watch([tab, () => route.params.id], async ([activeTab, runId], _previous, onCleanup) => {
  runMetadata.value = null
  rows.value = []
  error.value = ''
  if (activeTab === 'graphs' || activeTab === 'studies') {
    loading.value = false
    pageReady.value = true
    return
  }
  loading.value = true
  const url = activeTab === 'run' ? `/api/runs/${encodeURIComponent(runId)}/metadata`
    : activeTab === 'advice' ? '/api/advice/index' : '/api/runs/index'
  const controller = new AbortController()
  let active = true
  onCleanup(() => { active = false; controller.abort() })
  try {
    const response = await fetch(url, {signal: controller.signal})
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
    const data = await response.json()
    if (active) {
      if (activeTab === 'run') runMetadata.value = data
      else rows.value = data.rows
    }
  } catch (cause) {
    if (active) error.value = queryError(cause, controller.signal)
  } finally {
    if (active) {
      loading.value = false
      pageReady.value = true
    }
  }
}, {immediate: true})

watch(() => route.meta.run ? route.params.id : null, async (id, _previous, onCleanup) => {
  runGraph.value = null
  graphError.value = ''
  if (!id) return
  graphLoading.value = true
  const controller = new AbortController()
  const url = `/api/runs/${encodeURIComponent(id)}/advice-trend`
  let active = true
  onCleanup(() => {active = false; controller.abort()})
  try {
    const response = await fetch(url, {signal: controller.signal})
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
    const data = await response.json()
    if (active) runGraph.value = data
  } catch (cause) {
    if (active) graphError.value = queryError(cause, controller.signal)
  } finally {
    if (active) graphLoading.value = false
  }
}, {immediate: true})

</script>

<template>
  <ProblemModal :problem="selectedProblem" @close="selectedProblem = null" />
  <header v-show="false" class="viewer-toolbar"><ThemeSelect /></header>
  <main v-if="tab === 'run'" class="run-page">
    <a class="back-link" :href="router.resolve({name: 'dashboard'}).href" aria-label="Back to dashboard">← Back</a>
    <section class="drilldown" aria-label="Run drilldown">
      <header class="drilldown-header">
        <div class="run-summary">
          <dl class="metadata">
            <div><dt>Run</dt><dd>{{ String(route.params.id).split('/').pop().replace(/^\d{8}-\d{6}-/, '') }}</dd></div>
            <template v-if="runMetadata">
              <div><dt>Status</dt><dd><span class="status" :class="{success: runMetadata.exit_code === 0, failed: runMetadata.exit_code != null && runMetadata.exit_code !== 0}">{{ runMetadata.status }}</span></dd></div>
              <div><dt>Duration</dt><dd>{{ formatDuration(runMetadata.duration) }}</dd></div>
              <div><dt>Windows</dt><dd>{{ runMetadata.windows }}</dd></div>
              <div><dt>Best advice</dt><dd>{{ runMetadata.best == null ? '—' : runMetadata.best.toLocaleString(undefined, {maximumFractionDigits: 1}) }} {{ runMetadata.strategy === 'surprisal' ? 'bits' : 'chars' }}</dd></div>
              <div><dt>Problem</dt><dd><button class="problem-link" @click="selectedProblem = runMetadata.problem">{{ runMetadata.problem }}</button></dd></div>
              <div><dt>cap-strategy</dt><dd>{{ runMetadata.strategy }}</dd></div>
            </template>
          </dl>
          <p v-if="loading" role="status">Loading…</p>
          <p v-else-if="error" role="alert">{{ error }}</p>
        </div>
      </header>
      <div class="run-body">
        <ContentPanel v-model:expanded="graphsExpanded" title="Graphs" state-key="graphs" class="run-section run-graphs" :class="{collapsed: !graphsExpanded}" aria-label="Run graphs">
          <p v-if="graphLoading" role="status">Loading…</p>
          <p v-else-if="graphError" role="alert">{{ graphError }}</p>
          <CellChart v-else-if="chartData" :key="route.params.id" :chart-data="chartData" full-width all-points kind="advice" :controls="false" />
        </ContentPanel>
        <ContentPanel v-model:expanded="transcriptsExpanded" title="Transcripts" state-key="transcripts" class="run-section run-transcripts" :class="{collapsed: !transcriptsExpanded}" aria-label="Run transcripts">
          <RunWindows :key="route.params.id" :run-id="route.params.id" />
        </ContentPanel>
      </div>
    </section>
  </main>
  <main v-else>
    <Tabs :value="tab" @update:value="name => router.push({name})" aria-label="Views" class="view-tabs">
      <TabList @click.capture="preserveModifiedTabClick">
        <Tab value="dashboard" as="a" :href="router.resolve({name: 'dashboard'}).href">Dashboard</Tab>
        <Tab value="graphs" as="a" :href="router.resolve({name: 'graphs'}).href">Graphs</Tab>
        <Tab value="advice" as="a" :href="router.resolve({name: 'advice'}).href">Advice</Tab>
        <Tab value="studies" as="a" :href="router.resolve({name: 'studies'}).href">Studies</Tab>
      </TabList>
    </Tabs>
    <section v-if="tab === 'graphs'" aria-label="Graphs"><SlideGraphs /></section>
    <GuessTheArm v-else-if="route.name === 'guess-the-arm'" />
    <Screen v-else-if="route.name === 'screen'" />
    <HowChainsCompress v-else-if="route.name === 'how-chains-compress'" />
    <TextFeatures v-else-if="route.name === 'text-features'" />
    <BitsAgainstCharacters v-else-if="route.name === 'bits-against-characters'" />
    <ReliabilityAtLength v-else-if="route.name === 'reliability-at-length'" />
    <Studies v-else-if="tab === 'studies'" />
    <template v-else>
    <p v-if="error" role="alert">{{ error }}</p>
    <DataTable v-else-if="tab === 'advice'" :value="rows" :loading="loading" data-key="problem" striped-rows class="advice-table" :sort-field="adviceSort.field" :sort-order="adviceSort.order" @sort="event => adviceSort = {field: event.sortField, order: event.sortOrder}">
      <Column field="problem" header="Problem" sortable>
        <template #body="{data: row}"><button class="problem-link" @click="selectedProblem = row.problem">{{ row.problem }}</button></template>
      </Column>
      <Column field="summary" header="Question / Solution">
        <template #body="{data: row}">
          <div v-if="row.summary" class="summary-row"><b>Q</b><span>{{ row.summary }}</span></div>
          <hr v-if="row.summary && row.solution_summary" class="summary-divider" />
          <div v-if="row.solution_summary" class="summary-row"><b>S</b><span>{{ row.solution_summary }}</span></div>
        </template>
      </Column>
      <Column field="char" header="Char" sortable>
        <template #body="{data: row}">
          <AdviceCell v-if="row.char_turn_id" :key="row.char_run_id" :shared-height="rowAdviceHeight(row)" @height="adviceHeights[row.char_run_id] = $event" :turn-id="row.char_turn_id" :samples="row.char_samples" :transcripts="row.char_transcripts" :run-id="row.char_run_id" :turn="row.char_turn" :total-turns="row.char_total_turns" :score="row.char" :content="row.char_content" :label="`Problem ${row.problem} char advice turn`" />
          <span v-else>—</span>
        </template>
      </Column>
      <Column field="surprisal" header="Surprisal" sortable>
        <template #body="{data: row}">
          <AdviceCell v-if="row.surprisal_turn_id" :key="row.surprisal_run_id" :shared-height="rowAdviceHeight(row)" @height="adviceHeights[row.surprisal_run_id] = $event" :turn-id="row.surprisal_turn_id" :samples="row.surprisal_samples" :transcripts="row.surprisal_transcripts" :run-id="row.surprisal_run_id" :turn="row.surprisal_turn" :total-turns="row.surprisal_total_turns" surprisal :tokens="row.surprisal_tokens" :score="row.surprisal" :content="row.surprisal_content" :label="`Problem ${row.problem} surprisal advice turn`" />
          <span v-else>—</span>
        </template>
      </Column>
      <Column field="turn_diff" header="Turn diff" sortable style="width: 8rem">
        <template #body="{data: row}">{{ row.turn_diff ?? '—' }}</template>
      </Column>
      <template #empty><span v-if="!loading">No advice found.</span></template>
    </DataTable>
    <DataTable v-else :value="rows" :loading="loading" data-key="id" size="small" striped-rows class="run-table" :sort-field="dashboardSort.field" :sort-order="dashboardSort.order" @sort="event => dashboardSort = {field: event.sortField, order: event.sortOrder}">
      <Column field="id" header="Run" sortable>
        <template #body="{data: row}">
          <a :href="router.resolve({name: 'run', params: {id: row.id}}).href">{{ row.id.split('/').pop().replace(/^\d{8}-\d{6}-/, '') }}</a>
        </template>
      </Column>
      <Column field="problem" header="Problem" sortable>
        <template #body="{data: row}"><button class="problem-link" @click="selectedProblem = row.problem">{{ row.problem }}</button></template>
      </Column>
      <Column field="strategy" header="cap-strategy" sortable />
      <Column field="status" header="Status" sortable>
        <template #body="{data: row}">
          <span class="status" :class="{success: row.exit_code === 0, failed: row.exit_code != null && row.exit_code !== 0}">{{ row.status }}</span>
        </template>
      </Column>
      <Column field="duration" header="Time" sortable>
        <template #body="{data: row}">{{ formatDuration(row.duration) }}</template>
      </Column>
      <Column field="turns" header="Turns" sortable />
      <Column field="best" header="Best advice" sortable>
        <template #body="{data: row}">{{ row.best == null ? '—' : row.best.toLocaleString(undefined, {maximumFractionDigits: 1}) }}</template>
      </Column>
      <template #empty>No runs found.</template>
    </DataTable>
    </template>
  </main>
</template>

<style scoped>
.view-tabs { margin-right: 52px; }
.run-page { padding-top: 8px; }
.run-page .back-link { margin-bottom: 12px; width: fit-content; }
.advice-table :deep(table) { table-layout: fixed; width: 100%; }
.advice-table :deep(th:first-child) { width: 8rem; }
.advice-table :deep(td) { padding: 1.5rem; vertical-align: top; white-space: normal; overflow-wrap: anywhere; }
.summary-row { display:flex; align-items:baseline; gap:0.5rem; }
.summary-row b { flex:none; width:0.75rem; }
.summary-divider { border:0; border-top:1px solid var(--viewer-border); margin:0.75rem 0; }
.advice-content { clear: both; margin: 0.75rem 0 0; max-width: 100%; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; line-height: 1.6; }
.problem-link { border: 0; padding: 0; background: none; color: var(--viewer-link); font: inherit; text-decoration: underline; cursor: pointer; }
.advice-source { float: right; margin-left: 0.75rem; color: var(--viewer-muted); }
</style>
