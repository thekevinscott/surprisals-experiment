<script setup>
import {onMounted, onUnmounted, ref} from 'vue'
import ProblemModal from '../../components/ProblemModal.vue'
import {pageReady} from '../../composables/pageScroll.js'
import {queryJson} from '../../utils/query-json.js'
import ScreenRun from './ScreenRun.vue'
const data = ref(null), error = ref(''), problem = ref(null)
const controller = new AbortController()
onUnmounted(() => controller.abort())
onMounted(async () => {
  try { data.value = await queryJson('/api/studies/screen', controller.signal) }
  catch (cause) { if (!controller.signal.aborted) error.value = cause.message }
  finally { if (!controller.signal.aborted) pageReady.value = true }
})
</script>
<template>
  <section aria-label="Phase 1 screen">
    <h2>Phase 1 screen</h2>
    <p>20 fresh T samples · medium thinking · PASS requires at least 18/20 and no unfinished samples.</p>
    <p class="snapshot-note">Snapshot: new completions appear after refreshing the viewer data. Each screen cell is shown separately, including retries.</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!data" role="status">Loading screen results…</p>
    <table v-else class="screen-table">
      <thead><tr><th>Problem</th><th>Characters</th><th>Surprisal</th></tr></thead>
      <tbody><tr v-for="pair in data.problems" :key="pair.problem">
        <th scope="row"><button class="problem-link" @click="problem = pair.problem">{{ pair.problem }}</button></th>
        <td v-for="arm in ['characters', 'surprisal']" :key="arm">
          <ScreenRun v-for="run in pair[arm]" :key="run.id" :run="run" />
          <p v-if="!pair[arm].length">No source run.</p>
        </td>
      </tr></tbody>
    </table>
    <ProblemModal v-if="problem" :problem-id="problem" @close="problem = null" />
  </section>
</template>
<style scoped>
.screen-table { width:100%; border-collapse:collapse; table-layout:fixed; }
th, td { text-align:left; vertical-align:top; padding:12px; border-bottom:1px solid var(--viewer-border); }
td { white-space:normal; }
th:first-child { width:70px; }
td + td { border-left:1px solid var(--viewer-border); }
.problem-link { padding:0; border:0; background:none; color:var(--viewer-link); cursor:pointer; font:inherit; }
.snapshot-note { color:var(--viewer-muted); font-size:13px; }
</style>
