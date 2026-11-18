<script setup>
import {computed, ref} from 'vue'
import AdviceModal from './AdviceModal.vue'
const props = defineProps({data: Object})
const adviceOpen = ref(false)
const score = computed(() => props.data.best == null ? '—' : props.data.best.toLocaleString(undefined, {maximumFractionDigits: 1}) + (props.data.strategy === 'surprisal' ? ' bits' : ' chars'))
const duration = seconds => seconds == null ? '—' : `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m ${Math.floor(seconds % 60)}s`
</script>
<template>
  <a v-if="data.advice_id != null" href="#" class="best-advice" @click.prevent.stop="adviceOpen = true">Best advice: {{ score }}</a>
  <span v-else>Best advice: {{ score }}</span>
  <span title="Span between first and last timestamped replies; excludes generation before the first reply and testing after the last reply">time: {{ duration(data.duration) }}</span>
  <AdviceModal v-if="adviceOpen" :advice-id="data.advice_id" @close="adviceOpen = false" />
</template>
<style scoped>
.best-advice { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.advice-content { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
</style>
