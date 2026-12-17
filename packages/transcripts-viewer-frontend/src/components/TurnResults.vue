<script setup>
import SampleDetails from './SampleDetails.vue'
import PassBlocks from './PassBlocks.vue'
import ContentPanel from './ContentPanel.vue'
defineProps({samples: Array})
const details = new Map()
</script>
<template>
  <div class="sample-columns" :style="{'--sample-count': samples.length}">
    <ContentPanel v-for="sample in samples" :key="sample.id" local :collapsible="false" class="t-sample" :data-sample="sample.id" :title="`T${sample.position}`">
      <template #title><span class="sample-label" :class="sample.status ?? 'unknown'">T{{ sample.position }}</span></template>
      <template #actions><SampleDetails compact :ref="element => { if (element) details.set(sample.id, element); else details.delete(sample.id) }" :sample="sample" /></template>
      <div class="sample-tests">
        <PassBlocks v-if="sample.total" :passed="sample.passed" :total="sample.total" :cases="sample.cases" :select-case="index => details.get(sample.id)?.openTests(index)" />
        <span v-else class="unknown" title="No tests recorded">No tests recorded</span>
      </div>
    </ContentPanel>
  </div>
</template>
<style scoped>
/* Keep the TTranscripts/TSample layout with the current endpoint-backed dialogs. */
.sample-columns { display: grid; grid-template-columns: repeat(var(--sample-count), minmax(56px, 1fr)); gap: 4px; }
.t-sample { min-width:56px; margin:0; background:var(--viewer-gray); border:1px solid var(--viewer-border); border-radius:6px; }
.sample-label.passed { color:var(--viewer-pass); }
.sample-label.failed { color:var(--viewer-fail); }
.sample-label.unknown, .unknown { color:var(--viewer-muted); }
.sample-tests { display:flex; justify-content:center; align-items:center; min-width:0; height:16px; margin:0; padding:2px; font-size:10px; line-height:12px; }
.sample-tests > span:not(.pass-blocks) { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.t-sample :deep(.p-panel-header) { flex-wrap:nowrap; align-items:center; gap:0; padding:2px; }
.t-sample :deep(.p-panel-header-actions) { flex-wrap:nowrap; flex-shrink:0; gap:0; }
.t-sample :deep(.panel-label) { flex:1; flex-wrap:nowrap; gap:2px; align-self:center; }
.t-sample :deep(.p-panel-content) { padding:0; }
</style>
