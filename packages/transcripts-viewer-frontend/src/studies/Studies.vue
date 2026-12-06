<script setup>
import {onMounted} from 'vue'
import {pageReady} from '../composables/pageScroll.js'
onMounted(() => {pageReady.value = true})
</script>
<template>
  <section aria-label="Studies">
    <h2>Studies</h2>
    <a href="#/studies/screen">Phase 1 screen</a>
    <p>Compare both arms on 20 fresh T samples with medium thinking, with transcripts and test results.</p>
    <a href="#/studies/guess-the-arm">Guess the arm</a>
    <p>Read an advice text and guess which cap produced it.</p>
    <a href="#/studies/reliability-at-length">Reliability at matched length</a>
    <p>Compare T’s test pass rates for advice from both arms at similar lengths.</p>
    <a href="#/studies/bits-against-characters">Bits against characters</a>
    <p>How closely does the recorded bit score track advice length in surprisal runs?</p>
    <a href="#/studies/text-features">Text features by length</a>
    <p>Compare the kinds of advice text produced by both arms at similar lengths.</p>
    <a href="#/studies/how-chains-compress">How chains compress</a>
    <p>When advice improves, does the run trim the old text or rewrite it?</p>
  </section>
</template>
