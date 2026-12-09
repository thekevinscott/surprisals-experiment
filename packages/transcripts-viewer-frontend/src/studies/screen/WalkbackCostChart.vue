<script setup>
import {computed, nextTick, ref} from 'vue'
const props = defineProps({data: {type: Array, required: true}, absolute: Boolean})
const title = computed(() => props.absolute
  ? 'Cost of the walk-back: absolute change, final vs accepted'
  : 'Cost of the walk-back: advice score, final vs accepted')
const popupId = computed(() => props.absolute ? 'walkback-absolute-popup' : 'walkback-cost-popup')
// Presentation-only domains; differences and means are supplied by SQL.
const scales = computed(() => Object.fromEntries(props.data.map(arm => {
  const values = arm.points.map(point => value(point)).filter(Number.isFinite)
  const low = Math.min(0, ...values), high = Math.max(0, ...values)
  const rough = (high - low || 1) / 5
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].find(value => value * magnitude >= rough) * magnitude
  const min = Math.floor(low / step) * step, max = Math.ceil((high || step) / step) * step
  return [arm.arm, {min, max, ticks:Array.from({length:Math.round((max - min) / step) + 1}, (_, i) => min + i * step)}]
})))
const value = point => props.absolute ? point.absolute : point.percent
const mean = arm => props.absolute ? arm.mean_absolute : arm.mean_percent
const colors = {characters:'#3b82f6', surprisal:'#f59e0b', surprisal_density:'#f59e0b'}
const unit = arm => arm === 'surprisal_density' ? 'bits/char' : arm === 'surprisal' ? 'bits' : 'characters'
const independent = arm => props.absolute || arm?.arm === 'surprisal_density'
const x = (value, arm) => {
  if (!independent(arm)) return 300 + value / 125 * 1050
  const {min, max} = scales.value[arm.arm]
  return 300 + (value - min) / (max - min) * 1050
}
const y = index => props.absolute ? 110 + index * 230 : index < 2 ? 110 + index * 170 : 570
const score = (value, arm) => arm === 'surprisal_density'
  ? value.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})
  : Number(value.toFixed(1)).toLocaleString()
const percent = value => `${value > 0 ? '+' : ''}${score(value)}%`
const change = (value, arm) => `${value > 0 ? '+' : ''}${score(value, arm)} ${unit(arm)}`
const tooltip = (point, arm) => `${point.problem} · ${point.run} · ${point.steps_back} steps back · ${score(point.final, arm)} → ${score(point.accepted, arm)} ${unit(arm)}`
const popup = ref(null)
const popupElement = ref(null)
const showPopup = async (event, point, arm) => {
  const dot = event.currentTarget.getBoundingClientRect()
  popup.value = {point, arm, left:8, top:8}
  await nextTick()
  if (!popupElement.value) return
  const {width, height} = popupElement.value.getBoundingClientRect()
  popup.value.left = Math.max(8, Math.min(dot.right + 8, window.innerWidth - width - 8))
  popup.value.top = Math.max(8, Math.min(dot.bottom + 8, window.innerHeight - height - 8))
}
const hidePopup = () => { popup.value = null }
let jumpFrame
const jump = point => {
  hidePopup()
  const cell = document.getElementById(`screen-run-${point.run}`)?.closest('td')
  if (!cell) return
  cancelAnimationFrame(jumpFrame)
  for (const animation of cell.getAnimations()) animation.cancel()
  const center = () => cell.scrollIntoView({behavior:'instant', block:'center'})
  center()
  let started, stableSince, previous, highlighted = false
  const settle = now => {
    started ??= now
    const rect = cell.getBoundingClientRect()
    if (!previous || Math.abs(rect.top - previous.top) > 1 || Math.abs(rect.bottom - previous.bottom) > 1) stableSince = now
    center()
    previous = cell.getBoundingClientRect()
    if (!highlighted && (now - stableSince >= 120 || now - started >= 2000)) {
      cell.animate([{backgroundColor:'#fef08a'}, {backgroundColor:'transparent'}], {duration:2000, easing:'ease-out'})
      highlighted = true
    }
    // Lazy advice graphs change row heights after the jump.
    if (now - started < 2000) jumpFrame = requestAnimationFrame(settle)
  }
  jumpFrame = requestAnimationFrame(settle)
}
const jitter = run => {
  let hash = 0
  for (const char of run) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return ((hash >>> 0) % 51) - 25
}
</script>
<template>
  <figure class="walkback-cost-chart" :aria-label="title">
    <h2>{{ title }}</h2>
    <div class="plot">
      <svg :viewBox="absolute || data.length > 2 ? `0 0 1400 ${data.length * 230}` : '0 0 1400 440'" role="group"
        :aria-label="absolute ? 'Absolute change in advice score from final to accepted, separate axis per arm' : 'Percent increase in advice score from final to accepted, by arm'">
        <template v-if="!absolute">
        <g v-for="tick in [0,25,50,75,100,125]" :key="tick">
          <line :x1="x(tick)" :x2="x(tick)" y1="0" y2="380" stroke="var(--viewer-border)" />
          <text :x="x(tick)" y="407" text-anchor="middle">{{ tick ? '+' : '' }}{{ tick }}%</text>
        </g>
        <line x1="115" x2="1390" y1="380" y2="380" stroke="var(--viewer-text)" />
        </template>
        <g v-for="(arm, index) in data" :key="arm.arm" :data-arm="arm.arm">
          <g v-if="independent(arm)" class="row-axis" :class="{'density-axis': arm.arm === 'surprisal_density'}">
            <g v-for="tick in scales[arm.arm].ticks" :key="tick">
              <line :x1="x(tick, arm)" :x2="x(tick, arm)" :y1="y(index) - 55" :y2="y(index) + 55" stroke="var(--viewer-border)" />
              <text :x="x(tick, arm)" :y="y(index) + 82" :text-anchor="tick === scales[arm.arm].max ? 'end' : 'middle'">{{ absolute ? change(tick, arm.arm) : percent(tick) }}</text>
            </g>
            <line x1="300" x2="1350" :y1="y(index) + 55" :y2="y(index) + 55" stroke="var(--viewer-text)" />
            <text x="825" :y="y(index) + 110" text-anchor="middle" class="axis-label">{{ absolute ? 'Accepted − final' : 'Percent change, accepted vs final' }} ({{ unit(arm.arm) }}; each dot is one run)</text>
          </g>
          <text x="65" :y="y(index) - 5" text-anchor="middle">{{ arm.arm === 'characters' ? 'Characters' : 'Surprisal' }}<tspan v-if="arm.arm === 'surprisal_density'" x="65" dy="24">(bits/char)</tspan><tspan x="65" dy="24">({{ arm.n }} runs)</tspan></text>
          <text :x="independent(arm) ? x(0, arm) - 26 : 274" :y="y(index) + (arm.arm === 'surprisal_density' ? 45 : 5)" text-anchor="end" class="unchanged-label">{{ arm.unchanged }} unchanged</text>
          <circle :cx="x(0, arm)" :cy="y(index)" :r="Math.sqrt(42 + arm.unchanged * 14) * .8" :fill="colors[arm.arm]" stroke="white" :data-unchanged="arm.unchanged">
            <title>{{ arm.unchanged }} unchanged runs</title>
          </circle>
          <circle v-for="point in arm.points.filter(point => independent(arm) ? value(point) != null && value(point) !== 0 : point.percent !== 0)" :key="point.run" :data-run="point.run" :data-percent="point.percent" :data-absolute="absolute ? point.absolute : undefined"
            class="jump-dot" role="button" tabindex="0" :aria-label="`Show ${tooltip(point, arm.arm)}`"
            :aria-describedby="popup?.point.run === point.run && popup.arm === arm.arm ? popupId : undefined"
            @mouseenter="showPopup($event, point, arm.arm)" @mouseleave="hidePopup"
            @focus="showPopup($event, point, arm.arm)" @blur="hidePopup"
            @click="jump(point)" @keydown.enter.prevent="jump(point)" @keydown.space.prevent="jump(point)"
            :cx="x(value(point), arm)" :cy="y(index) + jitter(point.run)" r="6" :fill="colors[arm.arm]" stroke="white" />
          <template v-if="!independent(arm) || mean(arm) != null">
          <line :x1="x(mean(arm), arm)" :x2="x(mean(arm), arm)" :y1="y(index) - 55" :y2="y(index) + 55" stroke="#111" stroke-width="4" />
          <text :x="x(mean(arm), arm) + (independent(arm) && x(mean(arm), arm) > 900 ? -13 : 13)" :text-anchor="independent(arm) && x(mean(arm), arm) > 900 ? 'end' : undefined" :y="y(index) - 62" class="average">average {{ absolute ? change(arm.mean_absolute, arm.arm) : arm.arm === 'surprisal_density' ? percent(arm.mean_percent) : `+${Math.round(arm.mean_percent)}%` }} (mean {{ arm.arm === 'surprisal_density' ? score(arm.mean_final, arm.arm) : Math.round(arm.mean_final) }} → {{ arm.arm === 'surprisal_density' ? score(arm.mean_accepted, arm.arm) : Math.round(arm.mean_accepted) }} {{ unit(arm.arm) }})</text>
          </template>
        </g>
        <text v-if="!absolute" x="750" y="435" text-anchor="middle" class="axis-label">How much higher the accepted advice's score is than the final advice's (each dot is one run)</text>
      </svg>
    </div>
    <div v-if="popup" :id="popupId" ref="popupElement" class="advice-popup" role="tooltip"
      :style="{left:`${popup.left}px`, top:`${popup.top}px`}">
      <header>{{ popup.point.problem }} · {{ popup.point.run }} · {{ popup.point.steps_back }} steps back · {{ absolute ? change(popup.point.absolute, popup.arm) : percent(popup.point.percent) }}</header>
      <strong>Final · {{ score(popup.point.final, popup.arm) }} {{ unit(popup.arm) }}</strong>
      <pre>{{ popup.point.final_advice }}</pre>
      <strong>Accepted · {{ score(popup.point.accepted, popup.arm) }} {{ unit(popup.arm) }}</strong>
      <pre>{{ popup.point.accepted_advice }}</pre>
    </div>
  </figure>
</template>
<style scoped>
.walkback-cost-chart { margin:0 0 24px; }
h2 { margin:0 0 10px 115px; }
.plot { overflow-x:auto; }
svg { display:block;width:100%;min-width:960px; }
svg text { font:20px sans-serif;fill:var(--viewer-text); }
svg .average, svg .unchanged-label { font-size:18px; }
svg .axis-label, svg .density-axis text { font-size:18px; }
.unchanged-label { fill:var(--viewer-muted); }
.jump-dot { cursor:pointer; }
.jump-dot:focus-visible { outline:2px solid var(--viewer-text); outline-offset:3px; }
.advice-popup { position:fixed; z-index:1000; pointer-events:none; box-sizing:border-box; width:min(440px, calc(100vw - 16px)); max-height:calc(100vh - 16px); overflow:auto; padding:14px; border:1px solid var(--viewer-border); border-radius:8px; background:var(--viewer-surface); color:var(--viewer-text); box-shadow:0 4px 18px #0003; overflow-wrap:anywhere; }
.advice-popup header { margin-bottom:12px; font-size:13px; }
.advice-popup pre { margin:6px 0 14px; white-space:pre-wrap; font-family:monospace; }
.advice-popup pre:last-child { margin-bottom:0; }
</style>
