<script setup>
import { turnSummary } from '../composables/outcomes.js'
import { inject } from 'vue'
import TranscriptButton from './TranscriptButton.vue'
import TurnSummary from './TurnSummary.vue'
import ContentPanel from './ContentPanel.vue'
import RunTranscriptButton from './RunTranscriptButton.vue'
import TurnResults from './TurnResults.vue'
import TTranscripts from './TTranscripts.vue'
const props=defineProps({ turn: Object, shell: Boolean })
const link = inject('runLink', null)
</script>
<template>
  <ContentPanel :summary-right="shell" :collapsible="shell" :state-key="shell ? turn.id : undefined" class="turn-block" :data-turn="turn.position ?? turn.id" :title="`U · turn ${turn.position ?? turn.id}`" :href="shell ? undefined : link(turn.source)" :metadata="shell ? undefined : {'metadata.json':turn.metadata,'advice.json':turn.adviceMetadata}">
    <template #summary><TurnSummary v-if="shell" :turn="turn" /><span v-else>{{ turnSummary(turn) }}</span></template>
    <template #actions>
      <RunTranscriptButton v-if="shell" :transcript-id="turn.transcript_id" :position="turn.transcript_position" />
      <TranscriptButton v-else :source="turn.transcriptPath" :turn-source="turn.source" :turn-metadata="turn.metadata" label="💬" />
    </template>
    <p v-if="!shell && turn.error" class="turn-error" role="status">U failed: {{ turn.error }}</p>
    <TurnResults v-if="shell" :samples="turn.samples ?? []" />
    <TTranscripts v-else :samples="turn.samples ?? []" :columns="turn.sampleColumns" />
  </ContentPanel>
</template>
<style scoped>
.turn-block { background: var(--viewer-gray); --p-panel-header-padding: 2px 4px; --p-panel-content-padding: 0 4px 4px; }
.turn-block.summary-right :deep(> .p-panel-header .panel-label > strong) { flex: 0 0 5rem; }
.turn-block.summary-right :deep(> .p-panel-header .panel-summary) { flex: 1; margin-left: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); }
</style>
