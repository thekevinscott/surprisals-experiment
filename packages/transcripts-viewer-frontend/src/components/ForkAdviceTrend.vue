<script setup>
import {ref} from 'vue'
import ContentPanel from './ContentPanel.vue'
import AdviceTrend from './AdviceTrend.vue'
defineProps({src: String, rangeKey: String})
const expanded = ref(true)
</script>
<template>
  <ContentPanel v-model:expanded="expanded" title="Graph" :state-key="`${src}/graph`" class="fork-advice-trend">
    <AdviceTrend v-if="expanded" :src="src" :range-key="rangeKey" />
  </ContentPanel>
</template>
<style scoped>
.fork-advice-trend { margin-bottom: 8px; }
</style>
