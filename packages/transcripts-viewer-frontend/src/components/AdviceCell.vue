<script setup>
import {computed, ref, watch, onMounted, onUnmounted} from 'vue'
import AdviceSolutions from './AdviceSolutions.vue'
import Button from 'primevue/button'
import RunTranscriptButton from './RunTranscriptButton.vue'
import VirtualTranscript from './VirtualTranscript.vue'
import TokenText from './TokenText.vue'
import Dialog from 'primevue/dialog'
import AdviceScrubber from './AdviceScrubber.vue'
import {queryJson} from '../utils/query-json.js'
const props = defineProps({staticGraph:Boolean, acceptedIds:Array, sharedHeight:Number, hidePopout:Boolean, initialHistory:Array, initialMaxValue:Number, initialScreening:Object, initialSelected:{type:Number,default:0}, runId:String, turn:Number, totalTurns:Number, score:Number, content:String, label:String, surprisal:Boolean, tokens:Array, transcripts:Array, turnId:String, samples:Array})
const emit = defineEmits(['height', 'hover'])
const bodyHeight = computed(() => Math.max(tallest.value ?? 0, props.sharedHeight ?? 0) || null)
const cellElement = ref(null), maxValue = ref(props.initialMaxValue ?? 0), screening = ref(props.initialScreening ?? null)
const popoutOpen = ref(false), trajectoryOpen = ref(true), hoveredPoint = ref(null)
const selected = ref(props.initialSelected), history = ref(props.initialHistory ?? null), error = ref('')
const contentElement = ref(null)
const measurement = ref(null), tallest = ref(null), solutionsOpen = ref(false)
watch(tallest, value => emit('height', value ?? 0))
watch(hoveredPoint, i => emit('hover', i == null ? null : history.value[i]))
let pending, controller
watch(() => props.runId, () => {
  controller?.abort(); pending = null; history.value = null; selected.value = 0; tallest.value = null; error.value = ''; screening.value = null; maxValue.value = 0
  if (cellElement.value) observer?.observe(cellElement.value)
})
let observer
onMounted(() => {
  observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); activate() }
  })
  observer.observe(cellElement.value)
})
onUnmounted(() => {controller?.abort(); observer?.disconnect()})
async function activate(force = false) {
  if ((!force && history.value) || pending || !props.runId) return pending
  const selectedAdvice = force ? history.value?.[selected.value]?.advice_id : null
  const scope = new AbortController(); controller = scope
  error.value = ''
  pending = (async () => {
    try {
      const result = await queryJson(`/api/runs/${encodeURIComponent(props.runId)}/advice-history`, scope.signal)
      if (!scope.signal.aborted) {
        history.value = result.history; maxValue.value = props.surprisal ? result.max_score : result.max_length; screening.value = result.screening
        const restored = result.history.findIndex(point => point.advice_id === selectedAdvice)
        selected.value = restored < 0 ? result.history.length - 1 : restored
      }
    } catch (e) { if (!scope.signal.aborted) error.value = e.message }
    finally { if (!scope.signal.aborted) { pending = null } }
  })()
  return pending
}
async function openPopout() {
  await activate(true)
  popoutOpen.value = true
}
const current = computed(() => history.value === null
  ? {best_advice:props.score, content:props.content, tokens:props.tokens, transcripts:props.transcripts, turn_id:props.turnId, samples:props.samples, turn:props.turn + 1}
  : history.value[selected.value])
const currentTranscript = computed(() => current.value?.transcripts?.at(-1))
const accepted = computed(() => props.staticGraph ? null : screening.value?.accepted)
const isAccepted = point => props.staticGraph ? props.acceptedIds?.includes(point.advice_id) : point.advice_id === accepted.value?.id
const acceptedInHistory = computed(() => history.value?.some(point => point.advice_id === accepted.value?.id))
const x = turn => 20 + (turn - 1) / Math.max(1, props.totalTurns - 1) * 272
const unit = computed(() => props.surprisal ? 'bits' : 'chars')
const pointValue = point => props.surprisal ? point.best_advice : point.length
const acceptedValue = computed(() => props.surprisal ? accepted.value?.bits : accepted.value?.length)
const formatValue = value => value?.toLocaleString(undefined, {maximumFractionDigits:1})
const y = value => 62 - value / Math.max(1, maxValue.value) * 42
const trajectory = computed(() => {
  if (!history.value?.length) return null
  const points = history.value.map(point => ({x:x(point.turn), y:y(pointValue(point))}))
  const path = points.map((point, i) => i ? `H${point.x} V${point.y}` : `M${point.x},${point.y}`).join(' ')
  return {points, path:`${path} H${x(props.totalTurns)}`}
})
const screenLabel = (point, status = false) => [...new Set((point.screens ?? []).map(screen => `${status ? screen.status + ' ' : ''}${screen.passed}/20`))].join(' · ')
const resultLabel = point => screenLabel(point, !props.staticGraph)
const pointLabel = point => `Turn ${point.turn} · ${formatValue(pointValue(point))} ${unit.value}${resultLabel(point) ? ' · ' + resultLabel(point) : ''}`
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
  <div ref="cellElement" class="advice-cell" :data-run="runId" :class="{'advice-modal':hidePopout, 'static-graph':staticGraph}">
    <section class="trajectory-row">
      <div v-if="!staticGraph || hoveredPoint != null" class="trajectory-header">
        <button v-if="!staticGraph" class="trajectory-toggle" :aria-expanded="trajectoryOpen" @click="trajectoryOpen = !trajectoryOpen; hoveredPoint = null; if (trajectoryOpen) activate(true)">{{ trajectoryOpen ? '▾' : '▸' }} Graph</button>
        <span v-if="hoveredPoint != null" role="tooltip">{{ pointLabel(history[hoveredPoint]) }}</span>
      </div>
      <p v-if="history === null" class="screen-note">Loading advice history…</p>
      <div v-else v-show="trajectoryOpen" class="trajectory-plot">
        <svg class="trajectory" viewBox="0 0 300 90" preserveAspectRatio="none" role="group" :aria-label="`${label}: best passing advice in ${unit} by turn`">
          <title v-if="staticGraph">Best passing advice over turns 1–{{ totalTurns }}.</title>
          <title v-else>The slider's best passing advice over turns 1–{{ totalTurns }}. Select a point to inspect its advice.</title>
          <path v-if="trajectory" :d="trajectory.path" fill="none" stroke="var(--viewer-link)" stroke-width="1.5" vector-effect="non-scaling-stroke" />
        </svg>
        <span class="axis-label axis-unit">{{ surprisal ? 'Bits' : 'Chars' }}</span>
        <span class="axis-label axis-max">{{ formatValue(maxValue) }}</span>
        <span class="axis-label axis-zero">0</span>
        <span class="axis-label axis-first">Turn 1</span>
        <span class="axis-label axis-last">Turn {{ totalTurns }}</span>
        <component :is="staticGraph ? 'span' : 'button'" v-for="(point, i) in trajectory?.points ?? []" :key="i" class="trajectory-point"
          :class="[history[i].screen_status?.toLowerCase(), {accepted:isAccepted(history[i])}]"
          :data-advice="history[i].advice_id" :data-turn="history[i].turn"
          :style="{left:`${point.x / 3}%`, top:`${point.y / 90 * 100}%`}" :aria-label="pointLabel(history[i])"
          :title="`${pointLabel(history[i])}\n${history[i].content}`" :aria-pressed="staticGraph ? undefined : i === selected"
          @mouseenter="hoveredPoint = i" @mouseleave="hoveredPoint = null" @focus="hoveredPoint = i" @blur="hoveredPoint = null" @click="!staticGraph && (selected = i)">
          <span class="trajectory-marker"></span>
          <span v-if="history[i].screens?.length" class="screen-label">{{ screenLabel(history[i]) }}</span>
          <span v-if="isAccepted(history[i])" class="accepted-label">Accepted</span>
        </component>
        <span v-if="accepted && !acceptedInHistory" class="accepted-outside" :style="{left:`${x(accepted.turn) / 3}%`, top:`${y(acceptedValue) / 90 * 100}%`}" :title="`Accepted at turn ${accepted.turn}: ${formatValue(acceptedValue)} ${unit}\n${accepted.content}`">◆ Accepted</span>
      </div>
      <template v-if="!staticGraph">
      <p v-if="accepted" class="accepted-summary">Accepted = {{ accepted.steps_back }} {{ accepted.steps_back === 1 ? 'step' : 'steps' }} back from the final · {{ accepted.length }} chars vs final’s {{ screening.final_length }}.<span v-if="!acceptedInHistory"> Separate marker: accepted advice is outside the best-so-far line.</span></p>
      <p v-else-if="screening?.accepted_id === 'question'" class="accepted-summary">Accepted = original question (floor), after {{ screening.count }} advices.</p>
      <p v-else-if="screening?.next_id === null && screening.question_screens?.length" class="screen-note">No advice accepted. Original question screen failed.</p>
      <p v-else class="screen-note">Not yet accepted.<template v-if="screening?.next"> Next to screen = {{ screening.next.steps_back === 0 ? 'final advice' : `advice ${screening.next.steps_back} ${screening.next.steps_back === 1 ? 'step' : 'steps'} back from the final` }}.</template><template v-else-if="screening?.next_id === 'question'"> Next to screen = original question.</template></p>
      <details v-if="accepted" class="accepted-text"><summary>Accepted advice</summary><pre>{{ accepted.content }}</pre></details>
      <details v-if="screening?.question" class="accepted-text"><summary>Original question · floor</summary><p v-for="screen in screening.question_screens" :key="screen.id">{{ screen.status }} {{ screen.passed }}/20</p><pre>{{ screening.question }}</pre></details>
      </template>
    </section>
    <div v-if="!staticGraph" class="advice-main">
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
    <div v-if="!staticGraph" class="advice-slider-row">
      <AdviceScrubber v-model="selected" :turns="history?.map(point => point.turn) ?? [turn + 1]" :loaded="history !== null" :label="label" @activate="activate" />
      <small class="advice-source">Turn {{ current?.turn }}</small>
    </div>
    <Dialog v-if="!staticGraph" v-model:visible="popoutOpen" modal dismissable-mask header="Advice" :style="{width:'90vw', height:'90vh'}" :pt="{content:{style:{display:'flex', flex:'1', minHeight:'0', overflow:'hidden'}}}"><AdviceCell v-if="popoutOpen" v-bind="props" hide-popout :shared-height="undefined" :initial-history="history" :initial-max-value="maxValue" :initial-screening="screening" :initial-selected="selected" /></Dialog>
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
.trajectory { display:block; width:100%; height:150px; }
.axis-label { position:absolute; color:var(--viewer-muted); font:11px/1 sans-serif; pointer-events:none; }
.axis-unit { top:4px; left:0; }
.axis-max { top:17px; left:0; }
.axis-zero { top:100px; left:0; }
.axis-first { bottom:2px; left:6.6667%; }
.axis-last { bottom:2px; right:2.6667%; }
.trajectory-plot { position:relative; height:150px; margin:0 12px; }
.trajectory-point { color:var(--viewer-link); position:absolute; transform:translate(-50%, -50%); display:grid; place-items:center; width:6px; height:6px; padding:0; border:0; border-radius:50%; background:none; cursor:pointer; outline:none; }
.trajectory-marker { width:6px; height:6px; border-radius:50%; background:currentColor; }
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
.static-graph .trajectory-point { cursor:default; }
.static-graph .trajectory-header { position:absolute; top:0; right:0; z-index:1; pointer-events:none; }
.trajectory-point.pass, .accepted-summary, .accepted-outside { color:var(--viewer-pass); }
.trajectory-point.fail { color:var(--viewer-fail); }
.trajectory-point.unfinished { color:light-dark(#ac6500, #f4bd63); }
.trajectory-point.accepted { outline:2px solid var(--viewer-pass); outline-offset:4px; }
.screen-label, .accepted-label { position:absolute; white-space:nowrap; font-size:10px; }
.screen-label { top:10px; right:0; }
.accepted-label { bottom:12px; right:0; font-weight:bold; }
.accepted-outside { position:absolute; transform:translate(-50%,-50%); font-size:11px; white-space:nowrap; }
.accepted-summary, .screen-note { margin:6px 0; font-size:11px; }
.screen-note { color:var(--viewer-muted); }
.accepted-text { font-size:11px; margin:6px 0; }
.accepted-text pre { white-space:pre-wrap; overflow-wrap:anywhere; }
</style>
