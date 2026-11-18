<script setup>
import {computed, ref, watch, onUnmounted} from 'vue'
import AdviceSolutions from './AdviceSolutions.vue'
import Button from 'primevue/button'
import RunTranscriptButton from './RunTranscriptButton.vue'
import VirtualTranscript from './VirtualTranscript.vue'
import TokenText from './TokenText.vue'
import Dialog from 'primevue/dialog'
import AdviceScrubber from './AdviceScrubber.vue'
import {queryJson} from '../utils/query-json.js'
const props = defineProps({sharedHeight:Number, hidePopout:Boolean, initialHistory:Array, initialSelected:{type:Number,default:0}, runId:String, turn:Number, totalTurns:Number, score:Number, content:String, label:String, surprisal:Boolean, tokens:Array, transcripts:Array, turnId:String, samples:Array})
const emit = defineEmits(['height'])
const bodyHeight = computed(() => Math.max(tallest.value ?? 0, props.sharedHeight ?? 0) || null)
const popoutOpen = ref(false), trajectoryOpen = ref(true), hoveredPoint = ref(null)
const selected = ref(props.initialSelected), history = ref(props.initialHistory ?? null), error = ref('')
const contentElement = ref(null)
const measurement = ref(null), tallest = ref(null), solutionsOpen = ref(false)
watch(tallest, value => emit('height', value ?? 0))
let pending, controller
watch(() => props.runId, () => {
  controller?.abort(); pending = null; history.value = null; selected.value = 0; tallest.value = null; error.value = ''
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
async function openPopout() {
  await activate()
  popoutOpen.value = true
}
const current = computed(() => history.value === null
  ? {best_advice:props.score, content:props.content, tokens:props.tokens, transcripts:props.transcripts, turn_id:props.turnId, samples:props.samples, turn:props.turn + 1}
  : history.value[selected.value])
const currentTranscript = computed(() => current.value?.transcripts?.at(-1))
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
watch([contentElement, measurement], ([content, entries], _, cleanup) => {
  if (props.hidePopout || !content) return
  const measure = () => {
    tallest.value = Math.max(tallest.value ?? 0, content.getBoundingClientRect().height,
      ...Array.from(entries?.children ?? [], child => child.getBoundingClientRect().height))
  }
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(content)
  if (entries) observer.observe(entries)
  cleanup(() => observer.disconnect())
}, {flush:'post'})
</script>
<template>
  <div class="advice-cell" :class="{'advice-modal':hidePopout}">
    <section v-if="hidePopout" class="trajectory-row">
      <div class="trajectory-header">
        <button class="trajectory-toggle" :aria-expanded="trajectoryOpen" @click="trajectoryOpen = !trajectoryOpen; hoveredPoint = null">{{ trajectoryOpen ? '▾' : '▸' }} Graph</button>
        <span v-if="hoveredPoint != null" role="tooltip">Turn {{ history[hoveredPoint].turn }} · Best advice: {{ history[hoveredPoint].best_advice.toLocaleString(undefined, {maximumFractionDigits: 3}) }} {{ surprisal ? 'bits' : 'chars' }}</span>
      </div>
      <div v-show="trajectoryOpen" class="trajectory-plot">
        <svg class="trajectory" viewBox="0 0 300 60" preserveAspectRatio="none" role="group" :aria-label="`${label}: best advice trajectory`">
          <title>Best advice over turns 1–{{ totalTurns }}. Selected turn {{ current?.turn }}: {{ current?.best_advice }}</title>
          <path v-if="trajectory" :d="trajectory.path" fill="none" stroke="var(--viewer-link)" stroke-width="1.5" vector-effect="non-scaling-stroke" />
        </svg>
        <button v-for="(point, i) in trajectory?.points ?? []" :key="i" class="trajectory-point" :style="{left: `${point.x / 3}%`, top: `${point.y / 60 * 100}%`}" :aria-label="`Select turn ${history[i].turn}: best advice ${history[i].best_advice} ${surprisal ? 'bits' : 'chars'}`" :aria-pressed="i === selected"
          @mouseenter="hoveredPoint = i" @mouseleave="hoveredPoint = null" @focus="hoveredPoint = i" @blur="hoveredPoint = null" @click="selected = i">
          <span class="trajectory-marker"></span>
        </button>
      </div>
    </section>
    <div class="advice-main">
      <div class="advice-details">
        <div class="advice-heading"><strong>{{ error ? '—' : current?.best_advice?.toLocaleString(undefined, {maximumFractionDigits:1}) ?? '—' }}</strong><span class="advice-heading-end"><RunTranscriptButton v-for="item in hidePopout ? [] : current?.transcripts ?? []" :key="item.window" :transcript-id="item.transcript_id" :position="item.position" :window="item.window" :title="`Window ${item.window} · U transcript`" /><Button v-if="current?.turn_id" class="icon-button" text size="small" title="T solutions" aria-label="T solutions" @click.stop="solutionsOpen = true">&lt;/&gt;</Button><button v-if="!hidePopout" class="popout-button" title="Pop out" aria-label="Pop out" @click.stop="openPopout">⤢</button></span></div>
        <AdviceSolutions v-if="solutionsOpen" :key="current.turn_id" :samples="current.samples" @close="solutionsOpen = false" />
        <div class="advice-body" :style="{height: hidePopout || bodyHeight == null ? 'auto' : `${bodyHeight}px`}">
          <p v-if="error" role="alert">{{ error }}</p>
          <p v-else ref="contentElement" class="advice-content"><TokenText v-if="surprisal" :text="current?.content" :tokens="current?.tokens" /><template v-else>{{ current?.content ?? 'No qualifying advice yet.' }}</template></p>
        </div>
        <div v-if="!hidePopout" class="advice-measure" aria-hidden="true"><div ref="measurement"><p v-for="(point, i) in history ?? [{content}]" :key="i" class="advice-content">{{ point.content }}</p></div></div>
      </div>
      <div v-if="hidePopout" class="advice-transcript" aria-label="Selected advice transcript">
        <VirtualTranscript v-if="currentTranscript?.transcript_id && currentTranscript.position != null" :key="currentTranscript.transcript_id" :transcript-id="currentTranscript.transcript_id" :position="currentTranscript.position" position-part="B" role-context="advice" />
        <p v-else>Transcript position is not available for this turn.</p>
      </div>
    </div>
    <div class="advice-slider-row">
      <AdviceScrubber v-model="selected" :turns="history?.map(point => point.turn) ?? [turn + 1]" :loaded="history !== null" :label="label" @activate="activate" />
      <small class="advice-source">Turn {{ current?.turn }}</small>
    </div>
    <Dialog v-model:visible="popoutOpen" modal dismissable-mask header="Advice" :style="{width:'90vw', height:'90vh'}" :pt="{content:{style:{display:'flex', flex:'1', minHeight:'0', overflow:'hidden'}}}"><AdviceCell v-if="popoutOpen" v-bind="props" hide-popout :shared-height="undefined" :initial-history="history" :initial-selected="selected" /></Dialog>
  </div>
</template>
<style scoped>
.advice-cell { position:relative; min-width:0; }
.advice-heading { display:flex; justify-content:space-between; align-items:center; }
.advice-heading-end { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; }
.popout-button { border:0; background:none; color:inherit; cursor:pointer; padding:2px 4px; font-size:16px; }
.advice-source { display:block; color:var(--viewer-muted); font-size:11px; }
.advice-modal { display:flex; flex-direction:column; flex:1; min-height:0; }
.trajectory-row { flex-shrink:0; border-bottom:1px solid var(--viewer-border); padding-bottom:8px; }
.trajectory-header { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
.trajectory-toggle { border:0; padding:4px 0; background:none; color:inherit; font:inherit; cursor:pointer; }
.trajectory-header [role="tooltip"] { font-size:12px; color:var(--viewer-muted); }
.advice-modal .trajectory { display:block; width:100%; height:140px; }
.trajectory-plot { position:relative; height:140px; }
.trajectory-point { position:absolute; transform:translate(-50%, -50%); display:grid; place-items:center; width:6px; height:6px; padding:0; border:0; border-radius:50%; background:none; cursor:pointer; outline:none; }
.trajectory-marker { width:6px; height:6px; border-radius:50%; background:var(--viewer-link); }
.trajectory-point[aria-pressed="true"], .trajectory-point[aria-pressed="true"] .trajectory-marker { width:10px; height:10px; background:var(--viewer-text); }
.trajectory-point:focus-visible { outline:2px solid var(--viewer-link); outline-offset:2px; }
.advice-modal .advice-main { display:flex; flex:1; min-height:0; }
.advice-modal .advice-details, .advice-transcript { flex:1; min-width:0; }
.advice-modal .advice-details { flex:0 0 25%; overflow:auto; border-right:1px solid var(--viewer-border); }
.advice-modal .advice-details, .advice-modal .advice-transcript { box-sizing:border-box; padding:8px; }
.advice-transcript { flex:0 0 75%; display:flex; flex-direction:column; min-height:0; overflow:hidden; }
.advice-transcript :deep(.virtual-transcript) { flex:1; min-height:0; height:auto; }
.advice-transcript :deep(.transcript-loading), .advice-transcript :deep(.transcript-toolbar), .advice-transcript :deep(.block-navigation) { flex-shrink:0; }
.advice-modal .advice-slider-row { flex-shrink:0; border-top:1px solid var(--viewer-border); padding:8px 0 0; }
.advice-body { box-sizing:content-box; transition:height 200ms ease; }
.advice-content { font-family:ui-monospace, monospace; margin:0; white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.6; }
.advice-measure { position:absolute; width:100%; height:0; overflow:hidden; visibility:hidden; pointer-events:none; z-index:-1; }
</style>
