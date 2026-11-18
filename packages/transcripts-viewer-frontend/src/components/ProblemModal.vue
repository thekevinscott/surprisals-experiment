<script setup>
import {queryError} from '../utils/query-error.js'
import {ref, watch} from 'vue'
import Dialog from 'primevue/dialog'
import FileContent from './FileContent.vue'
import Tabs from 'primevue/tabs'
import TabList from 'primevue/tablist'
import Tab from 'primevue/tab'

const props = defineProps({problem: String})
const emit = defineEmits(['close'])
const files = ['question.txt', 'input_output.json', 'solutions.json']
const selected = ref(files[0]), data = ref(null), loading = ref(false), error = ref('')
watch(() => props.problem, () => { selected.value = files[0] })
watch([() => props.problem, selected], async ([problem, file], _previous, onCleanup) => {
  if (!problem) return
  data.value = null
  error.value = ''
  loading.value = true
  const controller = new AbortController()
  let timeout
  let active = true
  onCleanup(() => {active = false; clearTimeout(timeout); controller.abort()})
  try {
    const chunks = []
    let start = 0
    while (active) {
      const url = `/api/problems/${encodeURIComponent(problem)}?file=${encodeURIComponent(file)}&start=${start}`
      timeout = setTimeout(() => controller.abort(new Error(`Query exceeded 500 ms: ${url}`)), 500)
      const response = await fetch(url, {signal: controller.signal})
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
      const result = await response.json()
      clearTimeout(timeout)
      if (result.content == null) break
      chunks.push(result.content)
      if (result.next >= result.total) {
        if (active) data.value = {[file]: chunks.join('')}
        break
      }
      start = result.next
    }
  } catch (cause) {
    if (active) error.value = queryError(cause, controller.signal)
  } finally {
    clearTimeout(timeout)
    if (active) loading.value = false
  }
}, {immediate: true})
</script>

<template>
  <Dialog :visible="!!problem" @update:visible="value => {if (!value) emit('close')}" modal dismissable-mask
    :header="`Problem ${problem}`" :style="{width: 'calc(100vw - 64px)', maxWidth: '1100px', height: 'calc(100dvh - 64px)', maxHeight: '900px'}" :draggable="false">
    <Tabs v-model:value="selected">
      <TabList><Tab v-for="file in files" :key="file" :value="file">{{ file }}</Tab></TabList>
    </Tabs>
    <p v-if="loading" role="status">Loading…</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <div v-else-if="data?.[selected] != null" class="problem-content"><FileContent :key="selected" :name="selected" :text="data[selected]" /></div>
    <p v-else>File not available.</p>
  </Dialog>
</template>

<style scoped>
.problem-content { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
</style>
