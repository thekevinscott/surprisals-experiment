<script setup>
import {ref} from 'vue'
import {useRouter} from 'vue-router'
import ScreenSample from './ScreenSample.vue'
import AdviceCell from '../../components/AdviceCell.vue'
defineProps({run: Object})
const router = useRouter(), opened = ref(null)
const sampleLabel = sample => sample.passed === 1 ? 'pass' : sample.passed === 0 ? 'fail' : 'unfinished'
</script>
<template>
  <section class="screen-run" :data-run="run.id">
    <a class="source-run" :href="router.resolve({name:'run', params:{id:run.id}}).href">{{ run.id }}</a>
    <AdviceCell class="screen-advice" :run-id="run.id" :turn="0" :total-turns="run.total_turns" :surprisal="run.arm === 'surprisal'" :label="`${run.id} advice turn`" />
    <p v-if="!run.cells.length">No screen cell recorded.</p>
    <article v-for="screen in run.cells" :key="screen.id" class="screen-cell" :data-screen="screen.id">
      <div class="screen-heading"><strong :class="screen.status.toLowerCase()">{{ screen.status }}</strong><span>{{ screen.passed ?? '—' }}/20 · {{ screen.effort }}</span></div>
      <small>{{ screen.id }}</small>
      <template v-if="screen.advice_id || screen.is_question">
        <small>{{ screen.is_question ? 'Original question · floor' : screen.advice_id }}</small>
        <p v-if="screen.content === null">Advice text is missing from this snapshot.</p>
        <template v-else><p class="length">{{ screen.length }} characters</p><pre>{{ screen.content }}</pre></template>
        <div v-if="!screen.is_question" class="samples" aria-label="Screen samples">
          <button v-for="sample in screen.samples" :key="sample.position" :class="sampleLabel(sample)"
            :aria-label="`T${sample.position}: ${sampleLabel(sample)} — transcript and tests`"
            @click="opened = {screen, sample}">T{{ sample.position }} · {{ sampleLabel(sample) }}</button>
        </div>
      </template>
      <p v-else>Summary not recorded yet.</p>
    </article>
    <ScreenSample v-if="opened" :screen="opened.screen" :sample="opened.sample" @close="opened = null" />
  </section>
</template>
<style scoped>
.screen-run { min-width:0; }
.screen-advice { margin:12px 0; }
.source-run, small { display:block; font-size:11px; overflow-wrap:anywhere; }
small { color:var(--viewer-muted); margin:6px 0; }
.screen-cell { padding:12px 0; }
.screen-cell + .screen-cell { border-top:1px solid var(--viewer-border); }
.screen-heading { display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; }
.pass { color:var(--viewer-pass); }
.fail { color:var(--viewer-fail); }
.unfinished, .running { color:var(--viewer-muted); }
.length { margin-bottom:4px; font-size:12px; }
pre { margin:4px 0 12px; white-space:pre-wrap; overflow-wrap:anywhere; font-size:12px; }
.samples { display:grid; grid-template-columns:repeat(auto-fit,minmax(90px,1fr)); gap:4px; }
.samples button { border:1px solid var(--viewer-border); border-radius:4px; padding:6px; background:var(--viewer-surface); font:inherit; font-size:12px; cursor:pointer; }
</style>
