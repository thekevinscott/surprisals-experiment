<script setup>
import {ref} from 'vue'
import AdviceCell from '../../components/AdviceCell.vue'
defineProps({run: Object})
const hovered = ref(null)
</script>
<template>
  <section class="screen-run" :id="`screen-run-${run.id}`" :data-run="run.id">
    <header class="source-header">
      <span class="source-run">{{ run.id }}</span>
      <div class="source-outcomes">
        <template v-if="run.walkbacks?.length">
          <template v-for="walkback in run.walkbacks" :key="walkback.id">
            <p v-if="walkback.accepted" class="ended-score" :data-summary="walkback.id"><strong>{{ walkback.accepted.passed }}/20</strong> · {{ walkback.accepted.steps_back }} {{ walkback.accepted.steps_back === 1 ? 'step' : 'steps' }} back</p>
            <template v-else><p v-for="(screen, position) in walkback.history" :key="position"><strong>{{ screen.passed }}/20</strong></p></template>
          </template>
        </template>
        <template v-else>
          <template v-for="screen in run.cells" :key="screen.id"><p v-if="screen.advice_id || screen.is_question"><strong>{{ screen.passed }}/20</strong></p></template>
        </template>
      </div>
    </header>
    <AdviceCell class="screen-advice" static-graph :surprisal="run.arm === 'surprisal'" :accepted-ids="run.accepted_ids" :run-id="run.id" :turn="0" :total-turns="run.total_turns" :label="`${run.id} advice turn`" @hover="hovered = $event" />
    <template v-if="run.walkbacks?.length">
      <template v-for="walkback in run.walkbacks" :key="walkback.id">
        <article v-if="walkback.accepted" class="screen-ended" :data-summary="walkback.id" :data-advice="walkback.accepted.advice_id">
          <pre class="accepted-content">{{ hovered?.content ?? walkback.accepted.content }}</pre>
        </article>
        <template v-else>
          <article v-for="(screen, position) in walkback.history" :key="position" class="screen-cell" :data-advice="screen.advice_id">
            <pre>{{ screen.content }}</pre>
          </article>
        </template>
      </template>
    </template>
    <template v-else>
      <template v-for="screen in run.cells" :key="screen.id">
        <article v-if="screen.advice_id || screen.is_question" class="screen-cell" :data-screen="screen.id">
          <pre>{{ screen.content }}</pre>
        </article>
      </template>
    </template>
  </section>
</template>
<style scoped>
.screen-run { min-width:0; }
.screen-advice { margin:12px 0; }
.source-header { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
.source-run { min-width:0; font-size:11px; overflow-wrap:anywhere; color:var(--viewer-muted); }
.source-outcomes { flex-shrink:0; text-align:right; }
.source-outcomes p { margin:0; }
.screen-cell, .screen-ended { padding:8px 0; }
.screen-cell + .screen-cell { border-top:1px solid var(--viewer-border); }
p { margin:4px 0; font-size:12px; }
pre { margin:4px 0 12px; white-space:pre-wrap; overflow-wrap:anywhere; font-size:12px; }
</style>
