<script setup>
import {onMounted, onUnmounted, ref} from 'vue'
import Dialog from 'primevue/dialog'
import PythonCode from './PythonCode.vue'
import {queryJson} from '../utils/query-json.js'
const props = defineProps({samples:Array})
const emit = defineEmits(['close'])
const solutions = ref([]), loading = ref(true), error = ref('')
const controller = new AbortController()
onUnmounted(() => controller.abort())
onMounted(async () => {
  try {
    const result = await Promise.all(props.samples.map(async sample => {
      const {attempts} = await queryJson(`/api/samples/${encodeURIComponent(sample.id)}`, controller.signal)
      const attempt = attempts.findLast(attempt => attempt.tests.length) ?? attempts.at(-1)
      const file = attempt?.files.find(file => file.path === 'main.py')
      let content = null
      if (file) {
        content = ''
        let start = 0, page
        do {
          page = await queryJson(`/api/files/${encodeURIComponent(file.id)}?start=${start}`, controller.signal)
          content += page.content; start = page.next
        } while (start < page.total)
      }
      return {...sample, content, passed:attempt?.passed_tests ?? 0, total:attempt?.total_tests ?? 0}
    }))
    if (!controller.signal.aborted) solutions.value = result
  } catch (cause) { if (!controller.signal.aborted) error.value = cause.message }
  finally { if (!controller.signal.aborted) loading.value = false }
})
</script>
<template>
  <Dialog :visible="true" @update:visible="emit('close')" modal dismissable-mask :draggable="false" header="T solutions"
    :style="{width:'calc(100vw - 64px)',maxWidth:'1100px',height:'calc(100dvh - 64px)',maxHeight:'900px'}">
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" role="status">Loading solutions…</p>
    <template v-else>
      <section v-for="sample in solutions" :key="sample.id">
        <h3>T{{ sample.position }} · {{ sample.passed }}/{{ sample.total }} tests passed</h3>
        <PythonCode v-if="sample.content !== null" :text="sample.content" />
        <p v-else>No solution recorded.</p>
      </section>
    </template>
  </Dialog>
</template>
