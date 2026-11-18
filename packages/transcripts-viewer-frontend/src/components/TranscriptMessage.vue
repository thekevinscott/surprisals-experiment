<script setup>
import {computed} from 'vue'
import ContentPanel from './ContentPanel.vue'
const props = defineProps({text: String, label: String, stateKey: String})
const record = computed(() => { try { return JSON.parse(props.text) } catch { return null } })
const message = computed(() => record.value?.message ?? record.value)
const metadata = computed(() => {
  if (!record.value || typeof record.value !== 'object') return undefined
  const omit = new Set(['role', 'content', 'reasoning', 'sections', 'errorMessage', 'message'])
  const otherFields = value => Object.fromEntries(Object.entries(value).filter(([key]) => !omit.has(key)))
  const result = otherFields(record.value)
  if (record.value.message && typeof record.value.message === 'object') {
    const inner = otherFields(record.value.message)
    if (Object.keys(inner).length) result.message = inner
  }
  return Object.keys(result).length ? result : undefined
})
const readable = computed(() => message.value && ((typeof message.value.content === 'string' && message.value.content.length > 0) || (Array.isArray(message.value.content) && message.value.content.length > 0) || message.value.reasoning || message.value.sections || message.value.errorMessage))
</script>
<template>
  <ContentPanel class="transcript-record" :title="label" :state-key="stateKey" :expanded="true" :metadata="metadata">
    <pre v-if="!readable" class="original-record">{{ text }}</pre>
    <div v-else class="message-content">
      <template v-for="(text, name) in message.sections" :key="name"><h4>{{ name }}</h4><pre>{{ typeof text === 'string' ? text : JSON.stringify(text, null, 2) }}</pre></template>
      <pre v-if="message.errorMessage" class="record-error">{{ message.errorMessage }}</pre>
      <template v-if="message.reasoning"><h4>Reasoning</h4><pre>{{ message.reasoning }}</pre></template>
      <pre v-if="typeof message.content === 'string'">{{ message.content }}</pre>
      <template v-else v-for="(block, index) in message.content" :key="index">
        <pre v-if="typeof block === 'string'">{{ block }}</pre>
        <template v-else-if="block.type === 'text'"><pre>{{ block.text }}</pre></template>
        <template v-else-if="block.type === 'thinking'"><h4>Thinking</h4><pre>{{ block.thinking }}</pre></template>
        <pre v-else>{{ JSON.stringify(block, null, 2) }}</pre>
      </template>
    </div>
  </ContentPanel>
</template>
<style scoped>
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: ui-monospace,monospace; font-size: 12px; line-height: 1.5; min-height: 1em; }
.record-error { color:var(--viewer-fail); }
h4 { margin: 8px 0 4px; font-size: 12px; color: var(--viewer-muted); }
</style>
