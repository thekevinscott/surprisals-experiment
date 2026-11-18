<script setup>
import {ref} from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import VirtualTranscript from './VirtualTranscript.vue'
defineProps({transcriptId: String, position: Number, title: {type: String, default: 'U transcript'}})
const open = ref(false)
</script>
<template>
  <Button class="icon-button transcript-button" text size="small" label="💬" aria-label="Open transcript" title="Open transcript" @click.stop="open = true" />
  <Dialog v-if="open" v-model:visible="open" modal dismissable-mask :draggable="false" :header="title"
    :style="{width: 'calc(100vw - 64px)', maxWidth: '1100px', height: 'calc(100dvh - 64px)', maxHeight: '900px'}">
    <VirtualTranscript v-if="transcriptId" :transcript-id="transcriptId" :position="position" />
    <p v-else>Transcript position is not available for this turn.</p>
  </Dialog>
</template>
