<script setup>
import TurnBlock from './TurnBlock.vue'
defineProps({turns: Array})
</script>
<template>
  <div class="fork-turns">
    <template v-for="turn in turns" :key="turn.id">
      <TurnBlock :turn="turn" shell />
    </template>
  </div>
</template>
<style scoped>
.fork-turns { display: flex; flex-direction: column; gap: 8px; }
</style>
