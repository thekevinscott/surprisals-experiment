<script setup>
defineProps({results: Array})
</script>
<template>
  <div class="fork-turn-results" aria-label="Turn test results">
    <span v-for="turn in results" :key="turn.position" :class="turn.passed ? 'passed' : 'failed'"
      :title="`Turn ${turn.position}: ${turn.passed ? 'all 5 samples passed' : 'fewer than 5 samples passed'}`" />
  </div>
</template>
<style scoped>
.fork-turn-results { display: flex; gap: 4px; padding: 2px 0 2px 30px; }
span { width: 10px; height: 10px; border-radius: 2px; }
.passed { background: var(--viewer-pass); }
.failed { background: var(--viewer-fail); }
</style>
