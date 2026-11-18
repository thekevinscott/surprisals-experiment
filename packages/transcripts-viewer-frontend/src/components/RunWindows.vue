<script setup>
import {queryError} from '../utils/query-error.js'
import {ref, watch} from 'vue'
import ForkTurnResults from './ForkTurnResults.vue'
import ForkAdviceTrend from './ForkAdviceTrend.vue'
import AdviceTrend from './AdviceTrend.vue'
import QueryPanel from './QueryPanel.vue'
import RunSummary from './RunSummary.vue'
import ForkTurns from './ForkTurns.vue'
import ForkBranch from './ForkBranch.vue'

const props = defineProps({runId: String})
const windows = ref([]), loading = ref(false), error = ref('')
watch(() => props.runId, async (id, _previous, onCleanup) => {
  windows.value = []
  error.value = ''
  loading.value = true
  const controller = new AbortController()
  const url = `/api/runs/${encodeURIComponent(id)}/windows`
  const timeout = setTimeout(() => controller.abort(new Error(`Query exceeded 500 ms: ${url}`)), 500)
  let active = true
  onCleanup(() => {active = false; clearTimeout(timeout); controller.abort()})
  try {
    const response = await fetch(url, {signal: controller.signal})
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
    const data = await response.json()
    if (active) windows.value = data.windows
  } catch (cause) {
    if (active) error.value = queryError(cause, controller.signal)
  } finally {
    clearTimeout(timeout)
    if (active) loading.value = false
  }
}, {immediate: true})
</script>

<template>
  <div class="run-windows">
    <p v-if="loading" role="status">Loading windows…</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <template v-else>
      <QueryPanel v-for="window in windows" :key="window.id" :title="`Window ${window.position}`"
        :state-key="window.id" :data-window="window.position" :src="`/api/windows/${encodeURIComponent(window.id)}/forks`">
        <template #summary><RunSummary :data="window" /></template>
        <template #default="{data}">
          <AdviceTrend :src="`/api/windows/${encodeURIComponent(window.id)}/advice-trend`" />
          <div class="window-forks" :style="{'--fork-count': data.forks[0]?.fork_count ?? 1}">
            <template v-for="fork in data.forks" :key="`${fork.id}/${fork.phase}`">
              <ForkBranch v-if="fork.phase === 'parallel'" :fork="fork" :continues="!!fork.continues" shell />
            </template>
            <p v-if="!data.forks.length">No forks recorded.</p>
          </div>
          <div class="solo-phase" :style="{'--fork-count': data.forks[0]?.fork_count ?? 1}" role="group" aria-label="Solo continuation">
            <template v-for="fork in data.forks" :key="`${fork.id}/${fork.phase}`">
              <QueryPanel v-if="fork.phase === 'solo'" :src="`/api/forks/${encodeURIComponent(fork.id)}/get-run-fork?phase=solo`" class="solo" :style="{gridColumn: fork.position + 1}" :title="`Fork ${fork.position} · Solo continuation`" :state-key="`${fork.id}/solo`" :data-continuation="fork.position" >
                <template #summary><RunSummary :data="fork" /></template>
      <template #preview><ForkTurnResults :results="fork.turn_results" /></template>
                <template #default="{data}"><ForkAdviceTrend :range-key="`${fork.window_id}:solo`" :src="`/api/forks/${encodeURIComponent(fork.id)}/advice-trend?phase=solo`" /><ForkTurns :turns="data.turns" /></template>
              </QueryPanel>
            </template>
          </div>
        </template>
      </QueryPanel>
      <p v-if="!windows.length">No windows recorded.</p>
    </template>
  </div>
</template>

<style scoped>
.run-windows { display: flex; flex-direction: column; gap: 8px; }
.window-forks, .solo-phase { display: grid; grid-template-columns: repeat(var(--fork-count), minmax(0, 1fr)); gap: 8px; --parallel-rows: 1; }
.solo-phase { margin-top: 8px; }
.solo { --p-panel-background: var(--viewer-green); border-color: var(--viewer-green-border); }
</style>
