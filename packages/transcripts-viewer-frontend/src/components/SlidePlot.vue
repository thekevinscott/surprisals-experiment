<script setup>
// SVG axes/series follow the slides' WaitChart and CellChart; only pixel geometry is computed here.
import {computed,ref} from 'vue'
const props=defineProps({data:Object,kind:String,xLabel:String,yLabel:String})
const arm=ref(props.data.arms[0])
const problem=ref('')
const series=computed(()=>props.data.series.filter(s=>s.strategy===arm.value && (!problem.value || s.problem===problem.value)))
const domain=computed(()=>props.data.domains.plot)
const x=v=>70+(v-domain.value.x[0])/(domain.value.x[1]-domain.value.x[0])*820
const bottom=computed(()=>props.kind==='outcomes' ? Math.max(270,series.value.length*20+30) : 270)
const y=v=>bottom.value-(v-domain.value.y[0])/(domain.value.y[1]-domain.value.y[0])*(bottom.value-30)
const ticks=(axis)=>Array.from({length:6},(_,i)=>domain.value[axis][0]+i*(domain.value[axis][1]-domain.value[axis][0])/5)
const path=s=>s.points.map((p,i)=>`${i?'L':'M'}${x(p[0])},${y(p[1])}`).join(' ')
</script>
<template>
 <div class="slide-plot">
  <div class="filters"><button v-for="value in data.arms" :key="value" :aria-pressed="arm===value" @click="arm=value">{{ value }}</button><label>Problem <input v-model="problem" placeholder="All problems" /></label></div>
  <svg :viewBox="`0 0 930 ${bottom+55}`" role="img" :aria-label="`${yLabel} by ${xLabel}`">
   <g v-for="tick in (kind==='outcomes' ? series.map(s=>s.points[0][1]) : ticks('y'))" :key="tick"><line x1="70" x2="890" :y1="y(tick)" :y2="y(tick)"/><text x="62" :y="y(tick)+4" text-anchor="end">{{kind==='outcomes' ? series.find(s=>s.points[0][1]===tick)?.problem : tick.toLocaleString(undefined,{maximumFractionDigits:1})}}</text></g>
   <text v-for="tick in ticks('x')" :key="tick" :x="x(tick)" :y="bottom+20" text-anchor="middle">{{tick.toLocaleString(undefined,{maximumFractionDigits:1})}}</text>
   <text x="480" :y="bottom+45" text-anchor="middle">{{xLabel}}</text><text transform="translate(16 155) rotate(-90)" text-anchor="middle">{{yLabel}}</text>
   <g v-for="s in series" :key="s.cell" :data-series="s.cell">
    <path v-if="kind!=='difficulty'" :d="path(s)" fill="none" :stroke="s.color"/>
    <circle v-for="(p,i) in (kind==='outcomes' ? s.points.slice(-1) : s.points)" :key="i" :cx="x(p[0])" :cy="y(p[1])" :r="p[2]?4:2.5" :stroke="s.color" :fill="p[2]?'var(--viewer-surface)':s.color"><title>{{s.label}}: {{p[0]}} / {{p[1]}}{{p[2]?' (terminal / current)':''}}</title></circle>
   </g>
  </svg>
  <p v-if="!series.length">No matching data.</p>
  <details><summary>Run legend</summary><ul><li v-for="s in series" :key="s.cell"><span :style="{background:s.color}"/>{{kind==='outcomes' ? `${s.points[0][1]} · ` : ''}}{{s.label}}{{kind==='outcomes' ? (s.running ? ' · running' : s.exit_code === 0 ? ' · exit 0' : ' · stopped / failed') : ''}}</li></ul></details>
 </div>
</template>
<style scoped>
svg {width:100%;display:block} text{fill:var(--viewer-muted);font:12px sans-serif} line{stroke:var(--viewer-border)} path{stroke-width:1.2} .filters{display:flex;gap:8px;align-items:center;flex-wrap:wrap} button,input{font:inherit;background:var(--viewer-surface);color:var(--viewer-text);border:1px solid var(--viewer-border);border-radius:4px;padding:4px} button[aria-pressed=true]{background:var(--viewer-text);color:var(--viewer-surface)} ul{display:flex;flex-wrap:wrap;gap:8px 20px;padding:0;list-style:none;font-size:12px} li{display:flex;align-items:center;gap:5px} li span{width:14px;height:3px}
</style>
