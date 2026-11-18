<script setup>
import {computed, ref, watch} from 'vue'
import CellChart from './CellChart.vue'
import {createRunChartData} from '../graphs.js'
import {queryError} from '../utils/query-error.js'
const props = defineProps({src: String, rangeKey: String})
const graph = ref(null), error = ref(''), loading = ref(false)
const chart = computed(() => graph.value && createRunChartData({charts: {run: graph.value}}))
watch(() => props.src, async (url, _previous, onCleanup) => {
  graph.value = null; error.value = ''; loading.value = true
  const controller = new AbortController()
  let active = true
  const timeout = setTimeout(() => controller.abort(new Error(`Query exceeded 500 ms: ${url}`)), 500)
  onCleanup(() => {active = false; clearTimeout(timeout); controller.abort()})
  try {
    const response = await fetch(url, {signal: controller.signal, cache: 'no-store'})
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
    const data = await response.json()
    if (active) graph.value = data
  } catch (cause) {
    if (active) error.value = queryError(cause, controller.signal)
  } finally {
    clearTimeout(timeout)
    if (active) loading.value = false
  }
}, {immediate: true})
</script>
<template>
  <div class="advice-trend">
    <p v-if="loading" role="status">Loading graph…</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <CellChart v-else-if="chart" :chart-data="chart" :state-key="src" :range-key="rangeKey" :x-zoom="false" all-points full-width
      :plot-width="360" kind="advice" :controls="false" :show-legend="false" />
  </div>
</template>
<style scoped>
.advice-trend { min-width: 0; width: 100%; }
.advice-trend :deep(.cell-chart) { min-height: 208px; margin: 0 0 8px; }
.advice-trend :deep(.chart-legend), .advice-trend :deep(.filters) { display: none; }
.advice-trend :deep(svg) { width: 100%; height: 208px; }
</style>
