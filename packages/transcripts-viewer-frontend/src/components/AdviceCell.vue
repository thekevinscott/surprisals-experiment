<script setup>
import {computed, ref, watch, onUnmounted} from 'vue'
import AdviceSolutions from './AdviceSolutions.vue'
import Button from 'primevue/button'
import RunTranscriptButton from './RunTranscriptButton.vue'
import TokenText from './TokenText.vue'
import Dialog from 'primevue/dialog'
import AdviceScrubber from './AdviceScrubber.vue'
import {queryJson} from '../utils/query-json.js'
const props = defineProps({sharedHeight:Number, hidePopout:Boolean, initialHistory:Array, initialSelected:{type:Number,default:0}, runId:String, turn:Number, totalTurns:Number, score:Number, content:String, label:String, surprisal:Boolean, tokens:Array, transcripts:Array, turnId:String, samples:Array})
const emit = defineEmits(['height'])
const bodyHeight = computed(() => Math.max(tallest.value ?? 0, props.sharedHeight ?? 0) || null)
const popoutOpen = ref(false)
const selected = ref(props.initialSelected), history = ref(props.initialHistory ?? null), error = ref('')
const measurement = ref(null), tallest = ref(null), trajectoryOpen = ref(false), solutionsOpen = ref(false)
watch(tallest, value => emit('height', value ?? 0))
let pending, controller
watch(() => props.runId, () => {
  controller?.abort(); pending = null; history.value = null; selected.value = 0; tallest.value = null; trajectoryOpen.value = false; error.value = ''
})
onUnmounted(() => controller?.abort())
async function activate() {
  if (history.value || pending || !props.runId) return pending
  const scope = new AbortController(); controller = scope
  error.value = ''
  pending = (async () => {
    try {
      const result = await queryJson(`/api/runs/${encodeURIComponent(props.runId)}/advice-history`, scope.signal)
      if (!scope.signal.aborted) { history.value = result.history; selected.value = result.history.length - 1 }
    } catch (e) { if (!scope.signal.aborted) error.value = e.message }
    finally { if (!scope.signal.aborted) { pending = null } }
  })()
  return pending
}
const current = computed(() => history.value === null
  ? {best_advice:props.score, content:props.content, tokens:props.tokens, transcripts:props.transcripts, turn_id:props.turnId, samples:props.samples, turn:props.turn + 1}
  : history.value[selected.value])
const trajectory = computed(() => {
  if (!history.value?.length) return null
  const scores = history.value.map(point => point.best_advice)
  const low = Math.min(...scores), high = Math.max(...scores)
  const x = turn => 4 + (turn - 1) / Math.max(1, props.totalTurns - 1) * 292
  const y = score => high === low ? 30 : 54 - (score - low) / (high - low) * 48
  const points = history.value.map(point => ({x: x(point.turn), y: y(point.best_advice)}))
  const path = points.map((point, i) => i ? `H${point.x} V${point.y}` : `M${point.x},${point.y}`).join(' ')
  return {points, path: `${path} H${x(props.totalTurns)}`}
})
// These measurements only stabilize presentation; improvement selection is computed in SQL.
watch(measurement, (element, _, cleanup) => {
  if (!element) return
  const observer = new ResizeObserver(() => {
    tallest.value = Math.max(tallest.value ?? 0, ...Array.from(element.children, child => child.getBoundingClientRect().height))
  })
  observer.observe(element)
  cleanup(() => observer.disconnect())
}, {flush:'post'})
</script>
<template>
  <div class="advice-cell">
    <div class="advice-heading"><strong>{{ error ? '—' : current?.best_advice?.toLocaleString(undefined, {maximumFractionDigits:1}) ?? '—' }}</strong><span class="advice-heading-end"><RunTranscriptButton v-for="item in current?.transcripts ?? []" :key="item.window" :transcript-id="item.transcript_id" :position="item.position" :title="`Window ${item.window} · U transcript`" /><Button v-if="current?.turn_id" class="icon-button" text size="small" title="T solutions" aria-label="T solutions" @click.stop="solutionsOpen = true">&lt;/&gt;</Button><small class="advice-source">Turn {{ current?.turn }}</small><button v-if="!hidePopout" class="popout-button" title="Pop out" aria-label="Pop out" @click.stop="popoutOpen = true">⤢</button></span></div>
    <AdviceSolutions v-if="solutionsOpen" :key="current.turn_id" :samples="current.samples" @close="solutionsOpen = false" />
    <div class="advice-body" :style="{height: bodyHeight == null ? 'auto' : `${bodyHeight}px`}">
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-else class="advice-content"><TokenText v-if="surprisal" :text="current?.content" :tokens="current?.tokens" /><template v-else>{{ current?.content ?? 'No qualifying advice yet.' }}</template></p>
    </div>
    <div ref="measurement" class="advice-measure" aria-hidden="true"><p v-for="(point, i) in history ?? [{content}]" :key="i" class="advice-content">{{ point.content }}</p></div>
    <AdviceScrubber v-model="selected" :turns="history?.map(point => point.turn) ?? [turn + 1]" :loaded="history !== null" :label="label" @activate="activate" />
    <button class="trajectory-toggle" :aria-expanded="trajectoryOpen" @click="trajectoryOpen = !trajectoryOpen; if (trajectoryOpen) activate()">{{ trajectoryOpen ? '▾' : '▸' }} Trajectory</button>
    <svg v-if="trajectoryOpen && trajectory" class="trajectory" viewBox="0 0 300 60" preserveAspectRatio="none" role="img" :aria-label="`${label}: best advice trajectory`">
      <title>Best advice over turns 1–{{ totalTurns }}. Selected turn {{ current.turn }}: {{ current.best_advice }}</title>
      <path :d="trajectory.path" fill="none" stroke="var(--viewer-link)" stroke-width="1.5" vector-effect="non-scaling-stroke" />
      <circle :cx="trajectory.points[selected].x" :cy="trajectory.points[selected].y" r="3" fill="var(--viewer-text)" />
    </svg>
    <Dialog v-model:visible="popoutOpen" modal dismissable-mask header="Advice" :style="{width:'calc(100vw - 64px)', maxWidth:'1100px'}"><AdviceCell v-if="popoutOpen" v-bind="props" hide-popout :shared-height="undefined" :initial-history="history" :initial-selected="selected" /></Dialog>
  </div>
</template>
<style scoped>
.advice-cell { position:relative; min-width:0; }
.advice-heading { display:flex; justify-content:space-between; align-items:center; }
.advice-heading-end { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; }
.popout-button { border:0; background:none; color:inherit; cursor:pointer; padding:2px 4px; font-size:16px; }
.advice-source { color:var(--viewer-muted); font-size:11px; }
.trajectory-toggle { margin:6px 0; padding:0; border:0; background:none; color:var(--viewer-muted); cursor:pointer; }
.trajectory { display:block; width:100%; height:60px; }
.advice-body { box-sizing:content-box; transition:height 200ms ease; }
.advice-content { font-family:ui-monospace, monospace; margin:0; white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.6; }
.advice-measure { position:absolute; width:100%; visibility:hidden; pointer-events:none; z-index:-1; }
</style>
