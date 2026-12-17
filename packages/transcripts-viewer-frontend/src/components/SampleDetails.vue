<script setup>
import {ref, watch} from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import VirtualTranscript from './VirtualTranscript.vue'
import PythonCode from './PythonCode.vue'
import {queryJson} from '../utils/query-json.js'
const props = defineProps({sample:Object, compact:Boolean})
const requestedCase = ref(null)
defineExpose({openTests(index) { requestedCase.value = index; mode.value = 'tests' }})
const mode = ref(null), attempts = ref([]), selected = ref(''), loading = ref(false), error = ref(''), asset = ref(null)
watch(mode, async (mode, _, cleanup) => {
  attempts.value = []; selected.value = ''; error.value = ''; asset.value = null
  if (!mode) return
  const controller = new AbortController(); cleanup(() => controller.abort())
  loading.value = true
  try {
    const data = await queryJson(`/api/samples/${encodeURIComponent(props.sample.id)}`, controller.signal)
    if (controller.signal.aborted) return
    attempts.value = data.attempts
    const entries = data.attempts.flatMap(a => a[mode])
    selected.value = (mode === 'tests' && requestedCase.value != null ? entries.find(entry => entry.index === requestedCase.value) : entries[0])?.id ?? ''
    requestedCase.value = null
  } catch (e) { if (!controller.signal.aborted) error.value = e.message }
  finally { if (!controller.signal.aborted) loading.value = false }
})
watch(selected, async (id, _, cleanup) => {
  asset.value = null
  if (!id || mode.value === 'transcripts') return
  const controller = new AbortController(); cleanup(() => controller.abort())
  error.value = ''; loading.value = true
  try {
    let start = 0, result, content = '', stdout = '', stderr = ''
    do {
      result = await queryJson(`/api/${mode.value}/${encodeURIComponent(id)}?start=${start}`, controller.signal)
      content += result.content ?? ''; stdout += result.stdout ?? ''; stderr += result.stderr ?? ''; start = result.next
    } while (start < result.total)
    if (!controller.signal.aborted) asset.value = {...result, content, stdout, stderr}
  } catch (e) { if (!controller.signal.aborted) error.value = e.message }
  finally { if (!controller.signal.aborted) loading.value = false }
})
</script>
<template>
  <span class="sample-actions">
    <Button text class="icon-button" aria-label="Open solutions" title="Solutions" @click.stop="mode = 'files'">&lt;/&gt;</Button>
    <Button text class="icon-button transcript-button" aria-label="Open T transcript" title="Transcript" @click.stop="mode = 'transcripts'">💬</Button>
    <Button v-if="!compact" text class="icon-button" aria-label="Open test results" title="Test results" @click.stop="mode = 'tests'">✓</Button>
  </span>
  <Dialog v-if="mode" :visible="true" @update:visible="mode = null" modal dismissable-mask :draggable="false" :header="`T${sample.position} · ${mode === 'files' ? 'Solutions' : mode === 'tests' ? 'Test results' : 'Transcript'}`" :style="{width:'calc(100vw - 64px)',maxWidth:'1100px',height:'calc(100dvh - 64px)',maxHeight:'900px'}">
    <label>Attempt / {{ mode === 'tests' ? 'case' : 'file' }}
      <select v-model="selected" aria-label="Attempt / file">
        <optgroup v-for="attempt in attempts" :key="attempt.id" :label="`Attempt ${attempt.position}${attempt.timed_out ? ' (timed out)' : ''}`">
          <option v-for="entry in attempt[mode]" :key="entry.id" :value="entry.id">{{ entry.path ?? (entry.index == null ? entry.id.split('/transcripts/')[1] : `Case ${entry.index}: ${entry.status}`) }}</option>
        </optgroup>
      </select>
    </label>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" role="status">Loading…</p>
    <p v-else-if="!selected">No {{ mode }} recorded.</p>
    <VirtualTranscript v-if="mode === 'transcripts' && selected" :key="selected" :transcript-id="selected" />
    <PythonCode v-else-if="mode === 'files' && asset && selected.endsWith('.py')" :text="asset.content" />
    <pre v-else-if="mode === 'files' && asset">{{ asset.content }}</pre>
    <section v-else-if="asset"><strong>Case {{ asset.test }} · {{ asset.status }}</strong><h4>stdout</h4><pre>{{ asset.stdout }}</pre><h4>stderr</h4><pre>{{ asset.stderr }}</pre></section>
  </Dialog>
</template>
<style scoped>
.sample-actions { display:inline-flex; }
select { max-width:100%; margin:8px; }
pre { white-space:pre-wrap; overflow-wrap:anywhere; }
</style>
