<script setup>
import {queryError} from '../utils/query-error.js'
import {ref, watch} from 'vue'
import ContentPanel from './ContentPanel.vue'

const props = defineProps({title: String, stateKey: String, src: String, summary: String})
const expanded = ref(false), data = ref(null), loading = ref(false), error = ref('')
watch([() => props.src, expanded], async ([src, open], _previous, onCleanup) => {
  data.value = null
  loading.value = false
  error.value = ''
  if (!open) return
  let active = true
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(new Error(`Query exceeded 500 ms: ${src}`)), 500)
  onCleanup(() => {active = false; clearTimeout(timeout); controller.abort()})
  loading.value = true
  try {
    const response = await fetch(src, {signal: controller.signal, cache: 'no-store'})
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
  <ContentPanel summary-right v-model:expanded="expanded" :title="title" :state-key="stateKey">
    <template v-if="$slots.preview" #preview><slot name="preview" /></template>
    <template #summary><slot name="summary">{{ summary }}</slot></template>
    <p v-if="loading" role="status">Loading…</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <slot v-else-if="data !== null" :data="data" />
  </ContentPanel>
</template>
