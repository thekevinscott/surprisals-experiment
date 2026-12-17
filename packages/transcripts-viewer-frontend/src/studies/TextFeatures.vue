<script setup>
import {computed, onUnmounted, ref, watch} from 'vue'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import {pageReady} from '../composables/pageScroll.js'
import {queryJson} from '../utils/query-json.js'
import {queryError} from '../utils/query-error.js'
const data=ref(null), finals=ref(false), error=ref(''), mode=ref('all'), loading=ref(true), selectedGroup=ref('Basics')
let controller
watch(mode, async value=>{
  controller?.abort()
  const request=controller=new AbortController()
  error.value=''
  loading.value=true
  try {
    const result=await queryJson(`/api/studies/text-features?mode=${value}`,request.signal)
    if(!request.signal.aborted){data.value=result;finals.value=value==='finals-points'}
  } catch(e){if(!request.signal.aborted)error.value=queryError(e,request.signal)}
  finally {if(!request.signal.aborted){loading.value=false;pageReady.value=true}}
},{immediate:true})
onUnmounted(()=>controller?.abort())
const labels={non_ascii:'Non-ASCII share',letters:'ASCII letters or spaces',dictionary:'Dictionary-word share',python:'Parses as Python',tokens_per_char:'Tokens per code point',zlib_ratio:'zlib bytes / UTF-8 bytes',question_overlap:'Question overlap',solution_overlap:'Solution overlap',mean_word_length:'Mean word length',no_vowel_words:'Words without vowels',cjk:'CJK share',greek:'Greek share',math_symbols:'Math symbols and arrows',other_non_ascii:'Other non-ASCII',identifier_chars:'Identifier characters',digit_chars:'Number characters',operator_chars:'Operator / punctuation characters',whitespace_chars:'Whitespace characters',single_letter_identifiers:'Single-letter identifiers',program:'Program',code_fragment:'Code fragment',prose:'Prose',other:'Other',contest_pointer:'Contest pointer'}
const arms=['characters','surprisal'], colors=['light-dark(#2563a6, #60a5fa)','light-dark(#d57920, #fb923c)']
const ratios=['tokens_per_char','zlib_ratio','mean_word_length']
const format=(n,feature)=>n==null?'—':ratios.includes(feature)?n.toFixed(3):`${(n*100).toFixed(2)}%`
const difference=(n,feature)=>n==null?'—':ratios.includes(feature)?n.toFixed(3):`${(n*100).toFixed(2)} pp`
const tableFeatures=computed(()=>data.value.groups.find(g=>g.name===selectedGroup.value).features)
const summaryFor=feature=>data.value.summary.find(s=>s.feature===feature)
const rows=computed(()=>[...new Set(data.value.problems.map(p=>p.problem))].map(problem=>({problem,...data.value.problems.find(p=>p.problem===problem),...Object.fromEntries(data.value.problems.filter(p=>p.problem===problem).map(p=>[p.feature,p.difference]))})))
const domain=computed(()=>{const bins=data.value.pooled.map(p=>p.bin);return [Math.floor(Math.min(...bins)),Math.floor(Math.max(...bins))+1]})
const x=bin=>70+(bin-domain.value[0])/(domain.value[1]-domain.value[0])*820
const ymax=feature=>ratios.includes(feature)?Math.max(1,...data.value.pooled.filter(p=>p.feature===feature).map(p=>p.mean??0)):1
const y=(value,feature)=>270-value/ymax(feature)*240
const ticks=computed(()=>Array.from({length:6},(_,i)=>domain.value[0]+i*(domain.value[1]-domain.value[0])/5))
const points=(feature,arm)=>data.value.pooled.filter(p=>p.feature===feature&&p.arm===arm)
const path=(feature,arm)=>points(feature,arm).map((p,i,rows)=>p.mean==null?'':`${!i||rows[i-1].mean==null?'M':'L'}${x(p.bin+.5)},${y(p.mean,feature)}`).join(' ')
</script>
<template>
  <section aria-label="Text features by length">
    <h2>Text features by length</h2>
    <div class="mode-switch">
      <button :aria-pressed="mode==='all'" @click="mode='all'">All shared bands</button>
      <button :aria-pressed="mode==='short'" @click="mode='short'">Short bands only (under 32 characters)</button>
      <button :aria-pressed="mode==='finals'" @click="mode='finals'">Finals (binned)</button>
      <button :aria-pressed="mode==='finals-points'" @click="mode='finals-points'">Finals (points)</button>
    </div>
    <p>At equal length, does advice differ in kind between arms? {{ mode.startsWith('finals') ? 'Each run contributes once, with its final advice (its last best-so-far improvement), across all paired problems.' : 'Every turn contributes its advice text, including repeated uses, across all paired problems.' }} Length is measured in Unicode code points and grouped in half-octave bands. {{ mode.startsWith('finals') ? 'Each problem pairs its surprisal final with its characters final directly, ignoring bands.' : 'For each problem, arm means use equal weight over shared bands containing turns from both arms.' }} Positive differences mean higher feature values for surprisal; they do not imply better advice.</p>
    <p v-if="error" role="alert">{{ error }}</p><p v-else-if="!data">Loading…</p>
    <template v-else>
      <p>Non-ASCII counts code points above U+007F. Letter share counts ASCII letters and spaces. Dictionary words are ASCII-letter pieces of at least three letters, lowercased, found in /usr/share/dict/words. Python means compile succeeds and the text contains a newline or =, (, or :.</p>
      <p>Density uses the openai/gpt-oss-120b scorer tokenizer (without special tokens) per code point and zlib bytes per UTF-8 byte; these ratios and mean word length use raw units. Overlap counts repeated ASCII letter/digit/underscore pieces of length ≥2 found in the question or any solution. Words are ASCII-letter runs; vowel-free shares use words of length ≥2. Scripts count code points, with CJK and Greek assigned before math symbols/arrows; other non-ASCII excludes these groups. The lexer consumes ASCII identifiers (including trailing digits), numbers, whitespace, then other characters. A single-letter identifier excludes underscores.</p>
      <p>Types use the first matching rule: Python-gated text containing print(, input(, return or def is a program; otherwise operator/punctuation ≥15% and dictionary &lt;70% (or undefined) is a code fragment; dictionary ≥70% and ASCII letters/spaces ≥60% is prose; the rest is other. Contest pointers match a named contest prefix followed by a numeric problem ID (CF/Codeforces, ABC/ARC/AGC, LeetCode/LC, CSES, UVA or POJ).</p>
      <p>{{ data.features.includes('dictionary') ? 'The host dictionary was found.' : 'The host dictionary was absent; dictionary-word share is omitted.' }} Texts without eligible dictionary words have no dictionary share. Missing values are omitted from band means. A problem’s comparison is undefined if any shared band has no measured values for either arm; hover a point for measured and total turns. Empty advice has no length band ({{ data.empty_advice_turns }} turns). Missing feature records: {{ data.missing_feature_turns }} turns.</p>
      <div class="legend"><span v-for="(arm,i) in arms" :key="arm" :style="{color:colors[i]}">● {{ arm }}</span></div>
      <section v-for="group in data.groups" :key="group.name" :aria-label="group.name">
      <h3>{{ group.name }}</h3>
      <article v-for="summary in group.features.map(summaryFor)" :key="summary.feature">
        <h3>{{ labels[summary.feature] }}</h3>
        <p v-if="loading">Loading comparison…</p>
        <p v-else>{{ summary.shared_problems }} problems with shared bands · {{ summary.problems }} estimable comparisons · {{ summary.characters_turns }} characters turns / {{ summary.surprisal_turns }} surprisal turns · Mean difference {{ difference(summary.mean_difference,summary.feature) }} · Median {{ difference(summary.median_difference,summary.feature) }} · Higher surprisal / characters / tied: {{ summary.higher_surprisal }} / {{ summary.higher_characters }} / {{ summary.ties }} · Exact two-sided sign-test p = {{ summary.sign_test_p.toPrecision(4) }}</p>
        <svg v-if="data.pooled.length" viewBox="0 0 930 325" role="img" :aria-label="`${labels[summary.feature]} by advice length, logarithmic scale`">
          <g v-for="rate in [0,.2,.4,.6,.8,1]" :key="rate"><line x1="70" x2="890" :y1="y(rate*ymax(summary.feature),summary.feature)" :y2="y(rate*ymax(summary.feature),summary.feature)"/><text x="62" :y="y(rate*ymax(summary.feature),summary.feature)+4" text-anchor="end">{{ (rate*ymax(summary.feature)).toFixed(2) }}</text></g>
          <text v-for="tick in ticks" :key="tick" :x="x(tick)" y="290" text-anchor="middle">{{ Math.pow(2,tick/2).toLocaleString(undefined,{maximumFractionDigits:0}) }}</text>
          <text x="480" y="317" text-anchor="middle">Advice length in code points (log scale)</text>
          <text transform="translate(16 155) rotate(-90)" text-anchor="middle">{{ finals ? 'Feature value' : 'Mean feature value' }}</text>
          <template v-if="finals"><g v-for="(arm,i) in arms" :key="arm">
            <template v-for="(point,n) in points(summary.feature,arm)" :key="n"><circle v-if="point.mean!=null" :cx="x(point.bin)" :cy="y(point.mean,summary.feature)" r="4" :fill="colors[i]" fill-opacity=".6"><title>{{ arm }} · {{ Math.round(Math.pow(2,point.bin/2)) }} code points · {{ format(point.mean,summary.feature) }}</title></circle></template>
          </g></template>
          <template v-else><g v-for="(arm,i) in arms" :key="arm"><path :d="path(summary.feature,arm)" fill="none" :stroke="colors[i]"/>
            <template v-for="point in points(summary.feature,arm)" :key="point.bin"><circle v-if="point.mean!=null" :cx="x(point.bin+.5)" :cy="y(point.mean,summary.feature)" r="4" :fill="colors[i]"><title>{{ arm }} · [{{ Math.pow(2,point.bin/2).toFixed(2) }}, {{ Math.pow(2,(point.bin+1)/2).toFixed(2) }}) code points · {{ point.turns }} turns, {{ point.measured_turns }} measured · {{ format(point.mean,summary.feature) }}</title></circle></template>
          </g></template>
        </svg>
      </article>
      </section>
      <p>{{ finals ? 'Each point is one run’s final advice at its own length; summaries' : 'Curves pool turns within each band; summaries' }} compare problems with equal weight per shared band. Ties are excluded from the sign test.</p>
      <h3>Per-problem differences (surprisal − characters)</h3>
      <label>Measure group <select v-model="selectedGroup"><option v-for="group in data.groups" :key="group.name">{{ group.name }}</option></select></label>
      <DataTable :value="rows" :loading="loading"><Column field="problem" header="Problem" sortable/><template v-if="mode==='short'"><Column field="shared_bins" header="Shared short bands" sortable/><Column field="characters_turns" header="Characters turns" sortable/><Column field="surprisal_turns" header="Surprisal turns" sortable/></template><Column v-for="feature in tableFeatures" :key="feature" :field="feature" :header="labels[feature]" sortable><template #body="{data:row}">{{ difference(row[feature],feature) }}</template></Column></DataTable>
      <h3>Chains Kevin has read</h3>
      <p>Features below follow the selected measure group. Best-so-far improvements use the Advice tab’s chain rule and one-based turn numbers. A dash denotes an undefined share.</p>
      <article v-for="chain in data.chains" :key="`${chain.run_id}:${chain.turn}`" class="chain">
        <h4>Problem {{ chain.problem }} · {{ chain.arm }} · Turn {{ chain.turn }} · {{ chain.length }} code points</h4>
        <p><span v-for="feature in tableFeatures" :key="feature">{{ labels[feature] }}: {{ format(chain.features[feature],feature) }} · </span></p>
        <pre>{{ chain.content }}</pre>
      </article>
    </template>
  </section>
</template>
<style scoped>
.mode-switch{display:flex;gap:8px;margin-bottom:12px}.mode-switch button{padding:8px 12px;cursor:pointer}.mode-switch button[aria-pressed=true]{font-weight:bold;outline:2px solid var(--viewer-link)}
p{color:var(--viewer-muted)}svg{display:block;width:100%}svg text{fill:var(--viewer-muted);font:12px sans-serif}svg line{stroke:var(--viewer-border)}svg path{stroke-width:2}.legend{display:flex;gap:20px}.chain{border-top:1px solid var(--viewer-border);margin-top:20px}pre{white-space:pre-wrap;overflow-wrap:anywhere}
</style>
