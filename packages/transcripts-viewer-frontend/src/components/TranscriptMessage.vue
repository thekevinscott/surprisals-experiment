<script setup>
import {computed} from 'vue'
import ContentPanel from './ContentPanel.vue'
const props = defineProps({text: String, label: String, stateKey: String, uView: Boolean, part: String})
const record = computed(() => { try { return JSON.parse(props.text) } catch { return null } })
const message = computed(() => props.uView ? record.value : record.value?.message ?? record.value)
const hasContent = computed(() => message.value && typeof message.value === 'object' && message.value.role != null && Object.hasOwn(message.value, 'content'))
const displayParts = computed(() => {
  if (props.uView) return [record.value && typeof record.value === 'object' ? props.part === 'A' ? record.value.reasoning : record.value.content : props.text]
  if (!hasContent.value) return [props.text]
  const content = message.value.content
  if (!Array.isArray(content)) return [typeof content === 'string' ? content : JSON.stringify(content, null, 2)]
  const thinking = props.part?.startsWith('A')
  const selected = thinking ? [content.filter(part => part?.type === 'thinking')[Number(props.part.slice(1) || 1) - 1]] : content.filter(part => part?.type !== 'thinking')
  return selected.map(part => typeof part === 'string' ? part : part?.type === 'text' ? part.text : part?.type === 'thinking' ? part.thinking : JSON.stringify(part, null, 2))
})
const metadata = computed(() => {
  if (props.part?.startsWith('A') || !record.value || typeof record.value !== 'object') return undefined
  if (!props.uView && !hasContent.value) return undefined
  const omit = value => {
    const result = Object.fromEntries(Object.entries(value).filter(([key]) => !['role', 'content', ...(props.uView ? ['reasoning'] : [])].includes(key)))
    if (!props.uView && Array.isArray(value.content)) {
      const details = value.content.map(part => part?.type === 'text' || part?.type === 'thinking'
        ? Object.fromEntries(Object.entries(part).filter(([key]) => key !== (part.type === 'text' ? 'text' : 'thinking')))
        : null)
      if (details.some(part => part && Object.keys(part).some(key => key !== 'type'))) result.content = details
    }
    return result
  }
  const result = !props.uView && record.value.message ? {...record.value, message: omit(record.value.message)} : omit(record.value)
  return Object.keys(result).length ? result : undefined
})
</script>
<template>
  <ContentPanel class="transcript-record" :title="label" :state-key="stateKey" :expanded="true" :metadata="metadata">
    <pre v-for="(text, index) in displayParts" :key="index" class="original-record">{{ text }}</pre>
  </ContentPanel>
</template>
<style scoped>
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: ui-monospace,monospace; font-size: 12px; line-height: 1.5; min-height: 1em; }
</style>
