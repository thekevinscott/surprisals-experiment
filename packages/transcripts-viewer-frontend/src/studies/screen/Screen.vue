<script setup>
import {computed, nextTick, onMounted, onUnmounted, ref, watch} from 'vue'
import {useRoute} from 'vue-router'
import ProblemModal from '../../components/ProblemModal.vue'
import {pageReady} from '../../composables/pageScroll.js'
import {queryJson} from '../../utils/query-json.js'
import ScreenRun from './ScreenRun.vue'
import StepsBackChart from './StepsBackChart.vue'
import WalkbackCostChart from './WalkbackCostChart.vue'
const data = ref(null), error = ref(''), problem = ref(null)
const route = useRoute()
const costs = computed(() => data.value ? [...data.value.walkback_cost, ...(data.value.walkback_density_cost ? [data.value.walkback_density_cost] : [])] : [])
const controller = new AbortController()
let frame
onUnmounted(() => { controller.abort(); cancelAnimationFrame(frame) })
watch(() => data.value && route.query.problem, async target => {
  cancelAnimationFrame(frame)
  await nextTick()
  const row = target && document.getElementById(`screen-problem-${target}`)
  if (!row) return
  let started
  // Lazy advice cells and the router's own scroll restore move the row after render.
  const align = now => {
    started ??= now
    row.scrollIntoView({behavior:'instant', block:'start'})
    if (now - started < 2000) frame = requestAnimationFrame(align)
  }
  frame = requestAnimationFrame(align)
})
onMounted(async () => {
  try { data.value = await queryJson('/api/studies/screen', controller.signal) }
  catch (cause) { if (!controller.signal.aborted) error.value = cause.message }
  finally { if (!controller.signal.aborted) pageReady.value = true }
})
</script>
<template>
  <section aria-label="Phase 1 screen">
    <StepsBackChart v-if="data" :data="data.steps_back" />
    <WalkbackCostChart v-if="data" :data="costs" />
    <WalkbackCostChart v-if="data" :data="costs" absolute />
    <h2>Phase 1 screen</h2>
    <p>20 fresh T samples · medium thinking · PASS requires at least 18/20 and no unfinished samples.</p>
    <p class="snapshot-note">Snapshot: new completions appear after refreshing the viewer data.</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!data" role="status">Loading screen results…</p>
    <table v-else class="screen-table">
      <thead><tr><th>Problem</th><th>Characters</th><th>Surprisal</th></tr></thead>
      <tbody><tr v-for="pair in data.problems" :key="pair.problem" :id="`screen-problem-${pair.problem}`" :class="{targeted: pair.problem === route.query.problem}">
        <th scope="row"><button class="problem-link" @click="problem = pair.problem">{{ pair.problem }}</button> <a class="row-link" :href="`#/studies/screen?problem=${pair.problem}`" :aria-label="`Link to problem ${pair.problem}`">#</a></th>
        <td v-for="arm in ['characters', 'surprisal']" :key="arm">
          <ScreenRun v-for="run in pair[arm]" :key="run.id" :run="run" />
          <p v-if="!pair[arm].length">No source run.</p>
        </td>
      </tr></tbody>
    </table>
    <ProblemModal :problem="problem" @close="problem = null" />
  </section>
</template>
<style scoped>
.screen-table { width:100%; border-collapse:collapse; table-layout:fixed; }
th, td { text-align:left; vertical-align:top; padding:12px; border-bottom:1px solid var(--viewer-border); }
td { white-space:normal; }
th:first-child { width:84px; }
td + td { border-left:1px solid var(--viewer-border); }
.targeted { background:light-dark(#fef9c3,#3f3a1a); }
.problem-link { border:0; padding:0; background:none; color:var(--viewer-link); font:inherit; text-decoration:underline; cursor:pointer; }
.row-link { color:var(--viewer-muted); text-decoration:none; }
.snapshot-note { color:var(--viewer-muted); font-size:13px; }
</style>
