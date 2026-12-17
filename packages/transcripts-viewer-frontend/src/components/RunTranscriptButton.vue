<script setup>
import {ref} from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import VirtualTranscript from './VirtualTranscript.vue'
defineProps({transcriptId: String, position: Number, window: Number, title: {type: String, default: 'U transcript'}})
const open = ref(false)
</script>
<template>
  <Button class="icon-button transcript-button" text size="small" aria-label="Open transcript" title="Open transcript" @click.stop="open = true">💬<span v-if="window != null" class="window-number">({{ window }})</span></Button>
  <Dialog v-if="open" v-model:visible="open" modal dismissable-mask :draggable="false" :header="title"
    :style="{width: 'calc(100vw - 64px)', maxWidth: '1100px', height: 'calc(100dvh - 64px)', maxHeight: '900px'}">
    <VirtualTranscript v-if="transcriptId" :transcript-id="transcriptId" :position="position" />
    <p v-else>Transcript position is not available for this turn.</p>
  </Dialog>
</template>
<style scoped>
.transcript-button:has(.window-number) { position:relative;padding:0 7px 6px 0; }
.window-number { position:absolute;right:0;bottom:0;font-size:9px;line-height:1;color:var(--viewer-muted);pointer-events:none; }
</style>
