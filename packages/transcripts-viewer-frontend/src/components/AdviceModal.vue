<script setup>
import {queryError} from '../utils/query-error.js'
import {ref, watch} from 'vue'
import Dialog from 'primevue/dialog'
import TokenText from './TokenText.vue'
const props = defineProps({adviceId: String})
const emit = defineEmits(['close'])
const data = ref(null), loading = ref(false), error = ref('')
watch(() => props.adviceId, async (id, _previous, onCleanup) => {
  data.value = null
  error.value = ''
  loading.value = true
  const controller = new AbortController()
  const url = `/api/advices/${encodeURIComponent(id)}`
  const timeout = setTimeout(() => controller.abort(new Error(`Query exceeded 500 ms: ${url}`)), 500)
  let active = true
  onCleanup(() => {active = false; clearTimeout(timeout); controller.abort()})
  try {
    const response = await fetch(url, {signal: controller.signal})
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
    const result = await response.json()
    if (active) data.value = result
  } catch (cause) {
    if (active) error.value = queryError(cause, controller.signal)
  } finally {
    clearTimeout(timeout)
    if (active) loading.value = false
  }
}, {immediate: true})
</script>
<template>
  <Dialog :visible="true" @update:visible="value => {if (!value) emit('close')}" modal dismissable-mask :draggable="false"
    header="Best advice" :style="{width: 'calc(100vw - 64px)', maxWidth: '800px'}">
    <p v-if="loading" role="status">Loading advice…</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <template v-else-if="data">
      <p v-if="data.surprisal != null">Surprisal: {{ data.surprisal.toLocaleString(undefined, {maximumFractionDigits: 1}) }} bits</p>
      <div class="advice-content"><TokenText :text="data.content" :tokens="data.tokens" /></div>
    </template>
  </Dialog>
</template>
<style scoped>
.advice-content { font-family:ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
</style>
