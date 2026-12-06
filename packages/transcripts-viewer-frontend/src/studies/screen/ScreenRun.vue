<script setup>
import AdviceCell from '../../components/AdviceCell.vue'
defineProps({run: Object})
</script>
<template>
  <section class="screen-run" :data-run="run.id">
    <span class="source-run">{{ run.id }}</span>
    <AdviceCell class="screen-advice" static-graph :accepted-ids="run.accepted_ids" :run-id="run.id" :turn="0" :total-turns="run.total_turns" :label="`${run.id} advice turn`" />
    <template v-if="run.walkbacks?.length">
      <template v-for="walkback in run.walkbacks" :key="walkback.id">
        <article v-if="walkback.accepted" class="screen-ended" :data-summary="walkback.id" :data-advice="walkback.accepted.advice_id">
          <p class="ended-score"><strong>{{ walkback.accepted.passed }}/20</strong> · {{ walkback.accepted.steps_back }} {{ walkback.accepted.steps_back === 1 ? 'step' : 'steps' }} back</p>
          <pre class="accepted-content">{{ walkback.accepted.content }}</pre>
        </article>
        <template v-else>
          <article v-for="(screen, position) in walkback.history" :key="position" class="screen-cell" :data-advice="screen.advice_id">
            <p><strong>{{ screen.passed }}/20</strong></p><pre>{{ screen.content }}</pre>
          </article>
        </template>
      </template>
    </template>
    <template v-else>
      <template v-for="screen in run.cells" :key="screen.id">
        <article v-if="screen.advice_id || screen.is_question" class="screen-cell" :data-screen="screen.id">
          <p><strong>{{ screen.passed }}/20</strong></p><pre>{{ screen.content }}</pre>
        </article>
      </template>
    </template>
  </section>
</template>
<style scoped>
.screen-run { min-width:0; }
.screen-advice { margin:12px 0; }
.source-run { display:block; font-size:11px; overflow-wrap:anywhere; color:var(--viewer-muted); }
.screen-cell, .screen-ended { padding:8px 0; }
.screen-cell + .screen-cell { border-top:1px solid var(--viewer-border); }
p { margin:4px 0; font-size:12px; }
pre { margin:4px 0 12px; white-space:pre-wrap; overflow-wrap:anywhere; font-size:12px; }
</style>
