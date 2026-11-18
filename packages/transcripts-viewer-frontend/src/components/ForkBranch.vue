<script setup>
import ForkTurnResults from './ForkTurnResults.vue'
import ForkAdviceTrend from './ForkAdviceTrend.vue'
import QueryPanel from './QueryPanel.vue'
import RunSummary from './RunSummary.vue'
import ForkChart from './ForkChart.vue'
import ForkTurns from './ForkTurns.vue'
import TurnBlock from './TurnBlock.vue'
const props = defineProps({ fork: Object, windowId: Number, continues: Boolean, turnIds: Array, shell: Boolean })
const rowFor = id => props.turnIds.indexOf(id) + 3
</script>
<template>
  <section class="fork-branch" :class="{ continues, shell }" :data-fork="fork.id">
    <QueryPanel v-if="shell" :title="`Fork ${fork.position} · Parallel`" :state-key="fork.id" :expanded-state-key="`${fork.window_id}/parallel`" :src="`/api/forks/${encodeURIComponent(fork.id)}/get-run-fork?phase=parallel`">
      <template #summary><RunSummary :data="fork" /></template>
      <template #preview><ForkTurnResults :results="fork.turn_results" /></template>
      <template #default="{data}"><ForkAdviceTrend :range-key="`${fork.window_id}:parallel`" :src="`/api/forks/${encodeURIComponent(fork.id)}/advice-trend?phase=parallel`" /><ForkTurns :turns="data.turns" /></template>
    </QueryPanel>
    <template v-else>
    <div class="fork-heading"><strong>Fork {{ fork.id }}</strong></div>
    <ForkChart :window-id="windowId" :fork-id="fork.id" />
    <div class="turns"><TurnBlock v-for="turn in fork.parallel" :key="turn.id" :turn="turn" :style="{ gridRow: rowFor(turn.id) }" /></div>
    <p v-if="!fork.parallel.length">No turns recorded</p>
    </template>
  </section>
</template>
<style scoped>
.fork-branch { position: relative; display: grid; grid-template-rows: subgrid; grid-row: 1 / span var(--parallel-rows); min-width: 0; margin: 0; padding: 0 4px 4px; background: var(--viewer-gray); border: 1px solid var(--viewer-border); border-radius: 8px; }
.shell { display: block; align-self: start; padding: 0; }
.shell :deep(> .content-panel) { --p-panel-background: transparent; border: 0; }
.fork-heading { display: flex; gap: 8px; align-items: center; min-height: 24px; padding: 4px 0; line-height: 16px; }
.fork-chart { grid-row:2; }
.continues { background: var(--viewer-green); border-color: var(--viewer-green-border); }
strong { font-size: 12px; }
small { white-space: nowrap; color: var(--viewer-muted); font-size: 10px; }
.turns { display: contents; }
.turns > :deep(.turn-block) { align-self: center; }
p { font-size: 12px; color: var(--viewer-muted); }
</style>
