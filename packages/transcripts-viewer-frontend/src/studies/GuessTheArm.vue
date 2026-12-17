<script setup>
import {viewerFetch as fetch, isStatic} from '../composables/staticResources.js'

import {computed, ref, watch, onMounted, onUnmounted} from 'vue'
import {queryJson} from '../utils/query-json.js'
import {pageReady} from '../composables/pageScroll.js'
import {router} from '../router.js'
const items = ref([]), index = ref(0), note = ref(''), error = ref(''), loading = ref(true), saving = ref(false)
const results = ref(null), confirming = ref(false)
const controller = new AbortController()
const current = computed(() => items.value[index.value])
const answered = computed(() => items.value.filter(item => item.guess).length)
watch(current, item => {note.value = item?.note ?? ''}, {immediate: true})
async function reveal() {
  error.value = ''
  try { results.value = await queryJson('/api/studies/guess-the-arm/results', controller.signal); confirming.value = false }
  catch (cause) {if (!controller.signal.aborted) error.value = cause.message}
}
async function guess(value) {
  if (!current.value || saving.value || results.value || confirming.value) return
  saving.value = true; error.value = ''
  const item = current.value, savedNote = note.value
  try {
    const response = await fetch('/api/studies/guess-the-arm/responses', {method: 'POST',
      headers: {'Content-Type': 'application/json'}, signal: controller.signal,
      body: JSON.stringify({item_id: item.item_id, guess: value, note: savedNote})})
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
    item.guess = value; item.note = savedNote
    const next = items.value.findIndex((candidate, i) => i > index.value && !candidate.guess)
    const remaining = next >= 0 ? next : items.value.findIndex(candidate => !candidate.guess)
    if (remaining < 0) await reveal()
    else index.value = remaining
  } catch (cause) {if (!controller.signal.aborted) error.value = cause.message}
  finally {saving.value = false}
}
function keyboard(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.target.closest('input, textarea, [contenteditable="true"]')) return
  if (['c', 's'].includes(event.key.toLowerCase())) {event.preventDefault(); guess(event.key.toLowerCase() === 'c' ? 'characters' : 'surprisal')}
}
function turnLink(item) {
  const [, window, fork, turn] = item.turn_id.match(/\/windows\/(\d+)\/forks\/(\d+)\/turns\/(\d+)$/)
  return router.resolve({name:'turn', params:{id:item.run_id, window, fork, turn}}).href
}
const accuracy = value => value == null ? '—' : `${(value * 100).toFixed(1)}%`
onMounted(async () => {
  document.addEventListener('keydown', keyboard)
  try {
    items.value = (await queryJson('/api/studies/guess-the-arm/items', controller.signal)).items
    const next = items.value.findIndex(item => !item.guess)
    index.value = Math.max(0, next)
    if (items.value.length && next < 0) await reveal()
  } catch (cause) {if (!controller.signal.aborted) error.value = cause.message}
  finally {loading.value = false; pageReady.value = true}
})
onUnmounted(() => {controller.abort(); document.removeEventListener('keydown', keyboard)})
</script>
<template>
  <section class="guess-study" aria-label="Guess the arm">
    <a href="#/studies">← Studies</a>
    <h2>Guess the arm</h2>
    <p v-if="isStatic">Answers are saved only in this browser. They are not submitted to the researchers.</p>
    <details>
      <summary>Findings so far</summary>
      <p><strong>Pilot, 2026-11-23. One reader (Kevin), 21 of 94 items answered, no feedback during the test.</strong></p>
      <p>Question: at equal length, can a reader tell which cap produced an advice text?</p>
      <p>Design: for each of 47 problems, the surprisal run's best advice is paired with the passing advice from the characters run that is nearest in length (median gap 1 character, largest 17). Items are shown one at a time in a fixed shuffled order with nothing but the text.</p>
      <p>Result: 12 of 21 correct (57%). This is consistent with guessing (two-sided binomial p ≈ 0.66). By true arm: characters 5 of 7, surprisal 7 of 14.</p>
      <p>What it supports:</p>
      <ul>
        <li>No obvious tell at equal length. A reader who could spot the arm 80% of the time would rarely score this low.</li>
        <li>The reader's working rule was "clear means surprisal, messy means characters". Half of the surprisal texts (7 of 14) read as messy enough to be guessed characters.</li>
      </ul>
      <p>What it does not support:</p>
      <ul>
        <li>That the two arms are the same at equal length. A modest tell (say 65% accuracy) fits 21 guesses as well as no tell does.</li>
        <li>Anything about where each arm ends. The pairing compares the surprisal run's end point with a midpoint of the characters run, which goes on to much shorter advice.</li>
        <li>Anything about bits or about how reliably T solves from the advice.</li>
      </ul>
      <p>Limits: one reader who knows the hypotheses; the two texts of a pair come from the same problem, so guesses are not fully independent.</p>
      <p>The remaining 73 items are still blind: only totals were disclosed to the reader.</p>
    </details>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="loading" role="status">Loading…</p>
    <template v-else-if="results">
      <h3>Results</h3>
      <p v-for="total in results.totals" :key="total.arm">{{ total.arm }}: {{ total.correct }} / {{ total.answered }} correct · {{ accuracy(total.accuracy) }}</p>
      <button @click="results = null">Back to items</button>
      <div class="table-wrap"><table><thead><tr><th>Advice</th><th>Guess</th><th>Truth</th><th>Correct</th><th>Note</th><th>Length</th><th>Partner length</th><th>Turn</th></tr></thead>
        <tbody><tr v-for="item in results.items" :key="item.item_id"><td><pre>{{ item.text }}</pre></td><td>{{ item.guess ?? 'Unanswered' }}</td><td>{{ item.arm }}</td><td>{{ item.correct == null ? '—' : item.correct ? 'Yes' : 'No' }}</td><td>{{ item.note }}</td><td>{{ item.length }}</td><td>{{ item.partner_length }}</td><td><a :href="turnLink(item)">{{ item.problem }} · turn</a></td></tr></tbody>
      </table></div>
    </template>
    <template v-else-if="current">
      <p>{{ answered }} of {{ items.length }} answered</p>
      <pre class="advice-text">{{ current.text }}</pre>
      <label>What tipped you off? <input v-model="note" :disabled="saving" /></label>
      <div class="choices"><button :disabled="saving" :aria-pressed="current.guess === 'characters'" @click="guess('characters')">Characters</button><button :disabled="saving" :aria-pressed="current.guess === 'surprisal'" @click="guess('surprisal')">Surprisal</button></div>
      <p v-if="current.guess">Saved guess: {{ current.guess }}</p>
      <div class="choices"><button :disabled="saving || index === 0" @click="index--">Previous</button><span>Item {{ index + 1 }} of {{ items.length }}</span><button :disabled="saving || index === items.length - 1" @click="index++">Next</button><button :disabled="saving" @click="confirming = true">Show results</button></div>
      <div v-if="confirming" role="alertdialog" aria-label="Reveal answers">
        <p>Reveal the true arms? This will end the blind part of the study for the items you see.</p>
        <button @click="reveal">Reveal results</button><button @click="confirming = false">Keep guessing</button>
      </div>
    </template>
    <p v-else>No study items available.</p>
  </section>
</template>
<style scoped>
.guess-study { max-width:1100px; margin:1rem auto; }
pre { white-space:pre-wrap; overflow-wrap:anywhere; font-family:ui-monospace, monospace; }
.advice-text { padding:1.5rem; border:1px solid var(--viewer-border); background:var(--viewer-surface); line-height:1.6; }
label { display:flex; gap:1rem; align-items:center; } input { flex:1; }
.choices { display:flex; align-items:center; gap:1rem; margin:1rem 0; }
button[aria-pressed="true"] { outline:2px solid var(--viewer-link); }
td { vertical-align:top; } td:first-child { min-width:300px; }
</style>
