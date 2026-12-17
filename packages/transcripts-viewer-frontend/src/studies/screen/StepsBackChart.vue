<script setup>
import {computed} from 'vue'
const props = defineProps({data: {type: Object, required: true}})
const arms = [ {id:'characters', label:'Characters', color:'#3b82f6'}, {id:'surprisal', label:'Surprisal', color:'#f59e0b'} ]
const width = computed(() => Math.max(720, props.data.buckets.length * 100 + 80))
const maximum = computed(() => Math.max(1, ...props.data.buckets.flatMap(bucket => arms.map(arm => bucket[arm.id]))))
const tickStep = computed(() => Math.max(1, Math.ceil(maximum.value / 5)))
const ceiling = computed(() => Math.ceil(maximum.value / tickStep.value) * tickStep.value)
const ticks = computed(() => Array.from({length: ceiling.value / tickStep.value + 1}, (_, i) => i * tickStep.value))
const groupWidth = computed(() => (width.value - 80) / props.data.buckets.length)
const y = count => 250 - count / ceiling.value * 200
</script>
<template>
  <figure class="steps-back-chart" aria-label="Steps back to accepted advice">
    <h2>Steps back to accepted advice</h2>
    <div class="legend"><span v-for="arm in arms" :key="arm.id"><i :style="{background:arm.color}"></i>{{ arm.label }}</span></div>
    <div class="plot">
      <svg :viewBox="`0 0 ${width} 310`" :style="{minWidth:`${width}px`}" role="img" aria-label="Number of source runs by steps back, grouped by characters and surprisal">
        <g v-for="tick in ticks" :key="tick">
          <line x1="60" :x2="width - 20" :y1="y(tick)" :y2="y(tick)" stroke="var(--viewer-border)" />
          <text x="50" :y="y(tick) + 4" text-anchor="end">{{ tick }}</text>
        </g>
        <text x="18" y="150" transform="rotate(-90 18 150)" text-anchor="middle">Number of source runs</text>
        <g v-for="(bucket, index) in data.buckets" :key="bucket.label" :transform="`translate(${60 + groupWidth * (index + .5)},0)`">
          <g v-for="(arm, series) in arms" :key="arm.id" :data-arm="arm.id" :data-bucket="bucket.label" :data-count="bucket[arm.id]">
            <rect :x="series * 30 - 28" :y="y(bucket[arm.id])" width="26" :height="250 - y(bucket[arm.id])" :fill="arm.color">
              <title>{{ arm.label }} · {{ bucket.label }}: {{ bucket[arm.id] }} source runs</title>
            </rect>
            <text :x="series * 30 - 15" :y="y(bucket[arm.id]) - 6" text-anchor="middle">{{ bucket[arm.id] }}</text>
          </g>
          <text x="0" y="273" text-anchor="middle">{{ bucket.label }}</text>
        </g>
        <text :x="width / 2" y="301" text-anchor="middle">Steps back from final advice</text>
      </svg>
    </div>
    <figcaption><span v-for="(arm, index) in data.arms" :key="arm.arm">{{ index ? ' · ' : '' }}{{ arm.arm === 'characters' ? 'Characters' : 'Surprisal' }}: n={{ arm.n }}, median steps back={{ arm.median ?? '—' }}</span> (median among accepted runs)</figcaption>
  </figure>
</template>
<style scoped>
.steps-back-chart { margin:0 0 24px; }
h2 { margin-top:0; }
.legend { display:flex;gap:20px;margin:8px 0;font-size:14px; }
.legend span { display:flex;align-items:center;gap:6px; }
.legend i { width:14px;height:14px; }
.plot { overflow-x:auto; }
svg { display:block;width:100%;max-height:380px; }
svg text { font:12px sans-serif;fill:var(--viewer-text); }
figcaption { margin-top:8px;font-size:13px;color:var(--viewer-muted); }
</style>
