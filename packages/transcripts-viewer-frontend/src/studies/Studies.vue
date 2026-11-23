<script setup>
import {onMounted} from 'vue'
import {pageReady} from '../composables/pageScroll.js'
onMounted(() => {pageReady.value = true})
</script>
<template>
  <section aria-label="Studies">
    <h2>Studies</h2>
    <a href="#/studies/guess-the-arm">Guess the arm</a>
    <p>Read an advice text and guess which cap produced it.</p>
  </section>
</template>
