<script setup>
import {computed} from 'vue'
import ContentPanel from './ContentPanel.vue'
const props = defineProps({text: String, label: String, stateKey: String, uView: Boolean, part: String})
const record = computed(() => { try { return JSON.parse(props.text) } catch { return null } })
const displayText = computed(() => {
  if (!props.uView || !record.value || typeof record.value !== 'object') return props.text
  return props.part === 'A' ? record.value.reasoning : record.value.content
})
const metadata = computed(() => {
  if (!props.uView || props.part === 'A' || !record.value || typeof record.value !== 'object') return undefined
  const result = Object.fromEntries(Object.entries(record.value).filter(([key]) => !['role', 'content', 'reasoning'].includes(key)))
  return Object.keys(result).length ? result : undefined
})
</script>
<template>
  <ContentPanel class="transcript-record" :title="label" :state-key="stateKey" :expanded="true" :metadata="metadata">
    <pre class="original-record">{{ displayText }}</pre>
  </ContentPanel>
</template>
<style scoped>
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: ui-monospace,monospace; font-size: 12px; line-height: 1.5; min-height: 1em; }
</style>
