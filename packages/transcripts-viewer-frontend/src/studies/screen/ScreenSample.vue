<script setup>
import {computed, onMounted, onUnmounted, ref} from 'vue'
import Dialog from 'primevue/dialog'
import VirtualTranscript from '../../components/VirtualTranscript.vue'
import {queryJson} from '../../utils/query-json.js'
const props = defineProps({screen:Object, sample:Object})
const emit = defineEmits(['close'])
const attempts = ref([]), position = ref(null), transcript = ref(''), mode = ref('transcript'), loading = ref(true), error = ref('')
const selected = computed(() => attempts.value.find(attempt => attempt.position === position.value))
const controller = new AbortController()
onUnmounted(() => controller.abort())
function selectAttempt() { transcript.value = selected.value?.transcripts[0]?.id ?? '' }
onMounted(async () => {
  try {
    const data = await queryJson(`/api/studies/screen/cells/${encodeURIComponent(props.screen.id)}/samples/${props.sample.position}`, controller.signal)
    if (controller.signal.aborted) return
    attempts.value = data.attempts; position.value = data.attempts.at(-1)?.position ?? null; selectAttempt()
  } catch (cause) { if (!controller.signal.aborted) error.value = cause.message }
  finally { if (!controller.signal.aborted) loading.value = false }
})
</script>
<template>
  <Dialog :visible="true" @update:visible="emit('close')" modal dismissable-mask :draggable="false"
    :header="`Screen T${sample.position} · ${screen.effort}`" :style="{width:'calc(100vw - 64px)',maxWidth:'1100px',height:'calc(100dvh - 64px)',maxHeight:'900px'}">
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" role="status">Loading sample…</p>
    <p v-else-if="!attempts.length">No sample artifacts in this snapshot.</p>
    <template v-else>
      <nav class="sample-controls" aria-label="Sample artifacts">
        <label>Attempt <select v-model="position" @change="selectAttempt"><option v-for="attempt in attempts" :key="attempt.position" :value="attempt.position">{{ attempt.position }}</option></select></label>
        <button :aria-pressed="mode === 'transcript'" @click="mode = 'transcript'">Transcript</button>
        <button :aria-pressed="mode === 'tests'" @click="mode = 'tests'">tests.json</button>
        <span v-if="selected?.generation?.timed_out">Timed out</span>
        <span v-else>Generation exit: {{ selected?.generation?.exit_code ?? 'not recorded' }}</span>
      </nav>
      <template v-if="mode === 'transcript'">
        <label v-if="selected?.transcripts.length > 1">Transcript file <select v-model="transcript"><option v-for="file in selected.transcripts" :key="file.id" :value="file.id">{{ file.id }}</option></select></label>
        <VirtualTranscript v-if="transcript" :key="transcript" :transcript-id="transcript" />
        <p v-else>No transcript recorded for this attempt.</p>
      </template>
      <pre v-else-if="selected?.tests" class="screen-tests">{{ selected.tests }}</pre>
      <p v-else>tests.json not recorded for this attempt.</p>
    </template>
  </Dialog>
</template>
<style scoped>
.sample-controls { display:flex; flex-wrap:wrap; align-items:center; gap:12px; margin-bottom:12px; }
select { max-width:100%; }
button { border:1px solid var(--viewer-border); border-radius:4px; padding:6px 12px; background:var(--viewer-surface); color:inherit; cursor:pointer; }
button[aria-pressed="true"] { border-color:var(--viewer-link); }
pre { white-space:pre-wrap; overflow-wrap:anywhere; }
</style>
