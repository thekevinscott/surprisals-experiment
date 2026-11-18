<script>
const transcriptCache = new Map()
</script>
<script setup>
import {computed, nextTick, onUnmounted, reactive, ref, watch} from 'vue'
import {useVirtualizer} from '@tanstack/vue-virtual'
import {transcriptRowText} from '../utils/transcript-row.js'
import TranscriptMessage from './TranscriptMessage.vue'
import {queryError} from '../utils/query-error.js'
const props = defineProps({transcriptId: String, position: Number, positionPart: String})
const navigation = ref(null)
const viewport = ref(null), total = ref(0), ready = ref(false)
const rowRoles = ref([]), reasoningRows = ref([])
const uView = computed(() => props.transcriptId?.endsWith('/u/transcript.jsonl'))
const rows = reactive(new Map()), error = ref(''), loading = ref(false)
onUnmounted(() => rows.clear())
const virtualizer = useVirtualizer(computed(() => ({
  count: total.value,
  getScrollElement: () => viewport.value,
  estimateSize: () => 240,
  overscan: 5,
})))
// Preserve the visible text when a previously measured loading row above it
// receives its real height, including during upward scrolling.
virtualizer.value.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) =>
  item.end <= instance.getScrollOffset()
const items = computed(() => virtualizer.value.getVirtualItems())
const height = computed(() => virtualizer.value.getTotalSize())
const range = computed(() => {
  if (!ready.value || !items.value.length) return null
  const index = items.value[0].index
  return `${index}:${items.value.at(-1).index - index + 1}`
})
// Fetch one original row at a time. Both row bounds are zero-based and inclusive.
// Oversized rows use bounded transport chunks; only complete, unchanged records render.
function requestRow(id, index) {
  let cached = transcriptCache.get(id)
  if (!cached) { cached = {rows: new Map(), pending: new Map()}; transcriptCache.set(id, cached) }
  if (cached.rows.has(index)) return Promise.resolve({...cached.metadata, row: cached.rows.get(index)})
  if (!cached.pending.has(index)) {
    cached.pending.set(index, fetchRow(id, index).then(result => {
      cached.metadata = {total: result.total, roles: result.roles, has_reasoning: result.has_reasoning}
      cached.rows.set(index, result.row)
      return result
    }).finally(() => cached.pending.delete(index)))
  }
  return cached.pending.get(index)
}
async function fetchRow(id, index) {
  const chunks = []
  let contentStart = 0
  while (true) {
    const url = `/api/transcripts/${encodeURIComponent(id)}?start_inclusive=${index}&end_inclusive=${index}&content_start=${contentStart}`
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(new Error(`Query exceeded 500 ms: ${url}`)), 500)
    try {
      const response = await fetch(url, {signal: timeout.signal, cache: 'no-store'})
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
      const result = await response.json()
      const row = result.rows[0]
      if (!row) return {total: result.total, roles: result.roles, has_reasoning: result.has_reasoning, row: null}
      chunks.push(row.content)
      if (row.next >= row.content_length) return {total: result.total, roles: result.roles, has_reasoning: result.has_reasoning, row: {content: chunks.join('')}}
      contentStart = row.next
    } catch (cause) {
      throw timeout.signal.aborted ? timeout.signal.reason : cause
    } finally { clearTimeout(timer) }
  }
}
let activeController, initialPositioned = false, smoothSelection = false
const selectedPart = computed(() => props.positionPart ?? parts(props.position).at(-1))
function selected(index, part) { return props.position != null && index === props.position && part === selectedPart.value }
function scrollBehavior(smooth) { return smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' }
function centerSelection() {
  const button = navigation.value?.querySelector('[aria-current="true"]')
  if (button) navigation.value.scrollTo({left: button.offsetLeft - navigation.value.offsetLeft - (navigation.value.clientWidth - button.offsetWidth) / 2, behavior: scrollBehavior(smoothSelection)})
}
function requestScope(onCleanup) {
  const controller = new AbortController()
  let active = true
  onCleanup(() => {active = false; controller.abort()})
  return {controller, active: () => active}
}
watch([() => props.transcriptId, () => props.position], async ([id, position], previous, onCleanup) => {
  initialPositioned = false
  ready.value = false; error.value = ''
  const cached = transcriptCache.get(id), index = position ?? 0
  if (previous?.[0] !== id) { total.value = 0; rowRoles.value = []; reasoningRows.value = []; rows.clear() }
  for (const [index, row] of cached?.rows ?? []) if (row) rows.set(index, row)
  if (cached?.metadata) { rowRoles.value = cached.metadata.roles; reasoningRows.value = cached.metadata.has_reasoning }
  smoothSelection = !!cached?.rows.has(index)
  loading.value = !cached?.rows.has(index)
  const scope = requestScope(onCleanup)
  activeController = scope.controller
  try {
    const result = await requestRow(id, index)
    if (!scope.active()) return
    rowRoles.value = result.roles ?? []; reasoningRows.value = result.has_reasoning ?? []
    total.value = Math.min(result.total, props.position == null ? result.total : props.position + 1)
    if (result.row) rows.set(index, result.row)
    // Load the target's overscan before measuring; the old viewport must not trigger requests.
    if (props.position != null) {
      const nearby = await Promise.all(Array.from({length: Math.min(5, index)}, (_, i) => index - i - 1).map(async nearbyIndex => [nearbyIndex, await requestRow(id, nearbyIndex)]))
      if (!scope.active()) return
      for (const [nearbyIndex, result] of nearby) if (result.row) rows.set(nearbyIndex, result.row)
    }
    await nextTick()
    virtualizer.value.scrollToIndex(Math.min(index, Math.max(0, result.total - 1)), {align: 'start'})
    await alignInitialPosition()
    if (!scope.active()) return
    ready.value = true
  } catch (cause) {
    if (scope.active()) error.value = queryError(cause, scope.controller.signal)
  } finally {
    if (scope.active()) loading.value = false
  }
}, {immediate: true})
watch(range, async (value, _previous, onCleanup) => {
  if (!value) return
  const [index, offset] = value.split(':').map(Number)
  if (Array.from({length: offset}, (_, i) => index + i).every(i => rows.has(i))) { loading.value = false; await alignInitialPosition(); return }
  const scope = requestScope(onCleanup)
  error.value = ''; loading.value = true
  try {
    for (let position = index; position < index + offset; position++) {
      if (rows.has(position)) continue
      const result = await requestRow(props.transcriptId, position)
      if (!scope.active()) return
      if (result.row) rows.set(position, result.row)
    }
    await alignInitialPosition()
  } catch (cause) {
    if (scope.active()) error.value = queryError(cause, scope.controller.signal)
  } finally {
    if (scope.active()) loading.value = false
  }
})
// Align after the visible rows load so tall reasoning cannot clamp the initial scroll.
async function alignInitialPosition() {
  if (props.position == null || initialPositioned) return
  initialPositioned = true
  centerSelection()
  await jump(props.position, selectedPart.value, smoothSelection)
}
function rowText(index) {
  const row = rows.get(index)
  if (!row) return null
  return transcriptRowText(row.content)
}
function rowRole(index) {
  if (rowRoles.value[index] != null) return rowRoles.value[index]
  try { const record = JSON.parse(rowText(index)); return record.role ?? record.message?.role ?? record.type ?? 'record' } catch { return 'record' }
}
const roles = computed(() => [...new Set([
  ...(rowRoles.value.length ? rowRoles.value : [...rows.keys()].map(rowRole)),
  ...(reasoningRows.value.some(Boolean) ? ['reasoning'] : []),
])])
function partRole(index, part) { return part.startsWith('A') ? 'reasoning' : rowRole(index) }
function parts(index) {
  const count = reasoningRows.value[index]
  if (count) return [...Array.from({length: count}, (_, i) => count === 1 ? 'A' : `A${i + 1}`), 'B']
  if (!uView.value) return ['']
  try { const record = JSON.parse(rowText(index)); return record?.role === 'assistant' && typeof record.reasoning === 'string' && record.reasoning.length ? ['A', 'B'] : [''] } catch { return [''] }
}
async function jump(index, part, smooth = false) {
  const id = props.transcriptId, controller = activeController
  virtualizer.value.scrollToIndex(index, {align: 'start'})
  if (part && !rows.has(index)) {
    try {
      const result = await requestRow(id, index)
      if (controller.signal.aborted) return
      if (result.row) rows.set(index, result.row)
    } catch (cause) { error.value = queryError(cause, controller.signal); return }
  }
  await nextTick()
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  if (controller.signal.aborted) return
  if (part) {
    const row = viewport.value?.querySelector(`[data-transcript-row="${index}"]`)
    viewport.value?.querySelectorAll('[data-transcript-row]').forEach(element => virtualizer.value.measureElement(element))
    await nextTick()
    if (controller.signal.aborted) return
    const block = row?.querySelector(`[data-part="${part}"]`)
    if (block) viewport.value.scrollTo({top: viewport.value.scrollTop + block.getBoundingClientRect().top - viewport.value.getBoundingClientRect().top, behavior: scrollBehavior(smooth)})
  }
}
function measure(element) { if (element) virtualizer.value.measureElement(element) }
</script>
<template>
  <p v-if="error" role="alert">{{ error }}</p>
  <div class="transcript-loading" role="status"><span v-if="loading">Loading transcript…</span></div>
  <div class="transcript-toolbar"><span>{{ total }} records</span><div class="role-legend" aria-label="Transcript roles"><small>Roles</small><span v-for="role in roles" :key="role" :class="`message-${role}`"><i aria-hidden="true"></i>{{ role }}</span></div></div>
  <nav ref="navigation" class="block-navigation" aria-label="Transcript blocks">
    <template v-for="index in total" :key="index"><button v-for="part in parts(index - 1)" :key="part" :class="`message-${partRole(index - 1, part)}`" :aria-current="selected(index - 1, part) ? 'true' : undefined" :aria-label="`Jump to record ${index}${part}`" @click="jump(index - 1, part)">{{ index }}{{ part }}</button></template>
  </nav>
  <div ref="viewport" class="virtual-transcript" tabindex="0" aria-label="Transcript rows">
    <div :style="{height: `${height}px`, position: 'relative', width: '100%'}">
      <article v-for="item in items" :key="item.key" :ref="measure" :data-index="item.index"
        :data-transcript-row="item.index"
        :style="{position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${item.start}px)`}">
        <template v-if="rowText(item.index) !== null"><TranscriptMessage v-for="part in parts(item.index)" :key="part" class="transcript-record" :data-part="part"
          :class="[`message-${partRole(item.index, part)}`, {'selected-block': selected(item.index, part)}]" :label="`${item.index + 1}${part} · ${part.startsWith('A') ? 'reasoning' : rowRole(item.index)}`"
          :state-key="`${transcriptId}/row/${item.index}/${part}`" :text="rowText(item.index)" :u-view="uView" :part="part" /></template>
        <p v-else class="placeholder"><span v-if="ready">Loading row…</span></p>
      </article>
    </div>
    <p v-if="ready && !total">Empty transcript.</p>
  </div>
</template>
<style scoped>
:is(.role-legend > span, .block-navigation button, .transcript-record) { --transcript-color:color-mix(in srgb, var(--transcript-border, var(--viewer-border)) var(--transcript-tint, 38%), var(--viewer-surface)); }
.role-legend { display:flex; align-items:center; flex-wrap:wrap; gap:10px; }
.role-legend > span { display:inline-flex; align-items:center; gap:4px; }
.role-legend i { width:10px; height:10px; background:var(--transcript-color); }
.transcript-toolbar { display:flex; justify-content:space-between; font-size:12px; padding:4px; }
.block-navigation { display:flex; gap:4px; overflow-x:auto; padding:4px; }
.block-navigation button { flex:none; min-width:26px; padding:4px; cursor:pointer; border:1px solid var(--transcript-border,var(--viewer-border)); border-radius:4px; background:var(--transcript-color); color:var(--viewer-text); }

.block-navigation button[aria-current="true"] { outline:2px solid var(--viewer-text); outline-offset:1px; font-weight:700; }
.transcript-record.selected-block { outline:2px solid var(--viewer-text); outline-offset:1px; }
.transcript-loading { height: 22px; font-size: 12px; color: var(--viewer-muted); }
.virtual-transcript { height: 65vh; overflow: auto; contain: strict; overflow-anchor: none; scroll-behavior: auto; overscroll-behavior: contain; }
article { box-sizing: border-box; border-bottom: 1px solid var(--viewer-border); padding: 8px; }
.transcript-record { background:var(--transcript-color); --p-panel-background:var(--transcript-color); border-left: 3px solid var(--transcript-border, var(--viewer-border)); }
.message-system { --transcript-border: #a3aec0; }
.message-user { --transcript-border: #7096cd; }
.message-assistant { --transcript-border: #79a58b; }
.message-reasoning { --transcript-border: #a178bf; --transcript-tint:24%; }
.transcript-record.message-reasoning { border-left-color:var(--transcript-color); }
.message-toolResult, .message-tool { --transcript-border: #c0a46a; }
.row-number { font-size: 11px; color: var(--viewer-muted); }
pre { margin: 4px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; min-height: 1em; font-size: 12px; }
.placeholder { min-height: 210px; }
</style>
