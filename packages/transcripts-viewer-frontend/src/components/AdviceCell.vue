<script setup>
import {computed, ref, watch, onUnmounted} from 'vue'
import AdviceScrubber from './AdviceScrubber.vue'
import {queryJson} from '../utils/query-json.js'
const props = defineProps({runId:String, turn:Number, totalTurns:Number, score:Number, content:String, label:String})
const selected = ref(0), history = ref(null), loading = ref(false), error = ref(''), expanded = ref(false)
const measurement = ref(null), tallest = ref(128)
let pending, controller
watch(() => props.runId, () => {
  controller?.abort(); pending = null; history.value = null; selected.value = 0; loading.value = false; error.value = ''
})
onUnmounted(() => controller?.abort())
async function activate() {
  if (history.value || pending || !props.runId) return pending
  const scope = new AbortController(); controller = scope
  loading.value = true; error.value = ''
  pending = (async () => {
    try {
      const result = await queryJson(`/api/runs/${encodeURIComponent(props.runId)}/advice-history`, scope.signal)
      if (!scope.signal.aborted) { history.value = result.history; selected.value = result.history.length - 1 }
    } catch (e) { if (!scope.signal.aborted) error.value = e.message }
    finally { if (!scope.signal.aborted) { loading.value = false; pending = null } }
  })()
  return pending
}
const current = computed(() => history.value === null
  ? {best_advice:props.score, content:props.content, turn:props.turn + 1}
  : history.value[selected.value])
// These measurements only stabilize presentation; improvement selection is computed in SQL.
watch(measurement, (element, _, cleanup) => {
  if (!element) return
  const observer = new ResizeObserver(() => {
    tallest.value = Math.max(128, ...Array.from(element.children, child => child.getBoundingClientRect().height))
  })
  observer.observe(element)
  cleanup(() => observer.disconnect())
}, {flush:'post'})
</script>
<template>
  <div class="advice-cell">
    <div class="advice-heading"><strong>{{ loading || error ? '—' : current?.best_advice?.toLocaleString(undefined, {maximumFractionDigits:1}) ?? '—' }}</strong><small class="advice-source">Turn {{ current?.turn }}</small></div>
    <button class="advice-toggle" :aria-expanded="expanded" @click="expanded = !expanded; activate()">{{ expanded ? '▾' : '▸' }} Advice</button>
    <div class="advice-body" :style="{height: `${expanded ? tallest : 128}px`, overflowY: expanded ? 'visible' : 'auto'}">
      <p v-if="error" role="alert">{{ error }}</p><p v-else-if="loading" role="status">Loading advice…</p>
      <p v-else class="advice-content">{{ current?.content ?? 'No qualifying advice yet.' }}</p>
    </div>
    <div ref="measurement" class="advice-measure" aria-hidden="true"><p v-for="(point, i) in history ?? [{content}]" :key="i" class="advice-content">{{ point.content }}</p></div>
    <AdviceScrubber v-model="selected" :turns="history?.map(point => point.turn) ?? [turn + 1]" :loaded="history !== null" :label="label" @activate="activate" />
  </div>
</template>
<style scoped>
.advice-cell { position:relative; min-width:0; }
.advice-heading { display:flex; justify-content:space-between; align-items:center; }
.advice-source { color:var(--viewer-muted); font-size:11px; }
.advice-toggle { margin:6px 0; border:0; background:none; padding:0; color:var(--viewer-muted); cursor:pointer; }
.advice-body { box-sizing:content-box; }
.advice-content { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.6; }
.advice-measure { position:absolute; width:100%; visibility:hidden; pointer-events:none; z-index:-1; }
</style>
