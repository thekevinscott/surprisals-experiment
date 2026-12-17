<script setup>
import {computed, ref} from 'vue'
import AdviceModal from './AdviceModal.vue'
const props = defineProps({turn: Object})
const adviceOpen = ref(false)
const score = computed(() => props.turn.advice_score == null ? '—' : props.turn.advice_score.toLocaleString(undefined, {maximumFractionDigits: 1}) + (props.turn.strategy === 'surprisal' ? ' bits' : ' chars'))
</script>
<template>
  <span class="turn-test-results" role="group" aria-label="T sample results">
    <span v-for="sample in turn.samples" :key="sample.id" class="sample-result" :data-status="sample.status"
      role="img" :aria-label="`T${sample.position}: ${sample.total ? `${sample.passed}/${sample.total} tests passed` : 'No tests recorded'}`"
      :title="`T${sample.position}: ${sample.total ? `${sample.passed}/${sample.total} tests passed` : 'No tests recorded'}`" />
  </span>
  <a v-if="turn.advice_id != null" href="#" class="turn-advice" @click.prevent.stop="adviceOpen = true">Advice this turn: {{ score }}</a>
  <span v-else>Advice this turn: —</span>
  <AdviceModal v-if="adviceOpen" :advice-id="turn.advice_id" @close="adviceOpen = false" />
</template>
<style scoped>
.turn-test-results { display: inline-flex; align-items: center; gap: 3px; }
.sample-result { display: inline-block; width: 8px; height: 8px; background: var(--viewer-muted); }
.sample-result[data-status="passed"] { background: var(--viewer-pass); }
.sample-result[data-status="failed"] { background: var(--viewer-fail); }
.turn-advice { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
</style>
