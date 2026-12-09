<script setup>
import {computed, nextTick, ref} from 'vue'
const props = defineProps({data: {type: Array, required: true}, absolute: Boolean})
const title = computed(() => props.absolute
  ? 'Cost of the walk-back: absolute change, final vs accepted'
  : 'Cost of the walk-back: advice score, final vs accepted')
const popupId = computed(() => props.absolute ? 'walkback-absolute-popup' : 'walkback-cost-popup')
// Presentation-only domains; differences and means are supplied by SQL.
const domain = points => {
  const values = points.map(point => value(point)).filter(Number.isFinite)
  const low = Math.min(0, ...values), high = Math.max(0, ...values)
  const padding = (high - low || 1) * .05
  const min = low - padding, max = high + padding
  const rough = (max - min) / 5
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].find(value => value * magnitude >= rough) * magnitude
  const first = Math.ceil(min / step), last = Math.floor(max / step)
  return {min, max, ticks:Array.from({length:last - first + 1}, (_, i) => Number(((first + i) * step).toPrecision(12)))}
}
const scales = computed(() => props.absolute
  ? props.data.map(arm => ({arm:arm.arm, ...domain(arm.points)}))
  : [domain(props.data.flatMap(arm => arm.points))])
const value = point => props.absolute ? point.absolute : point.percent
const mean = arm => props.absolute ? arm.mean_absolute : arm.mean_percent
const colors = {characters:'#3b82f6', surprisal:'#f59e0b', surprisal_density:'#f59e0b'}
const unit = arm => arm === 'surprisal_density' ? 'bits/char' : arm === 'surprisal' ? 'bits' : 'characters'
const x = (value, arm) => {
  const {min, max} = props.absolute ? scales.value.find(scale => scale.arm === arm.arm) : scales.value[0]
  return 150 + (value - min) / (max - min) * 1235
}
const y = index => 110 + index * 230
const axisY = index => y(props.absolute ? index : props.data.length - 1)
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
      <svg :viewBox="`0 0 1400 ${data.length * 230}`" role="group"
        :aria-label="absolute ? 'Absolute change in advice score from final to accepted, separate axis per arm' : 'Percent change in advice score from final to accepted, shared axis for all arms'">
        <g v-for="(scale, index) in scales" :key="scale.arm ?? 'shared'" :class="absolute ? 'row-axis' : 'shared-axis'" :data-axis-arm="scale.arm" :data-min="scale.min" :data-max="scale.max">
          <g v-for="tick in scale.ticks" :key="tick">
            <line :x1="x(tick, scale)" :x2="x(tick, scale)" :y1="absolute ? y(index) - 55 : 55" :y2="axisY(index) + 55" stroke="var(--viewer-border)" />
            <text :x="x(tick, scale)" :y="axisY(index) + 82" :text-anchor="tick === scale.max ? 'end' : 'middle'">{{ absolute ? change(tick, scale.arm) : percent(tick) }}</text>
          </g>
          <line x1="150" x2="1385" :y1="axisY(index) + 55" :y2="axisY(index) + 55" stroke="var(--viewer-text)" />
          <text x="767.5" :y="axisY(index) + 110" text-anchor="middle" class="axis-label">{{ absolute ? `Accepted − final (${unit(scale.arm)})` : 'Percent change, accepted vs final' }}; each dot is one run</text>
        </g>
        <g v-for="(arm, index) in data" :key="arm.arm" :data-arm="arm.arm">
          <text x="65" :y="y(index) - 5" text-anchor="middle">{{ arm.arm === 'characters' ? 'Characters' : 'Surprisal' }}<tspan v-if="arm.arm !== 'characters'" x="65" dy="24">({{ unit(arm.arm) }})</tspan><tspan x="65" dy="24">({{ arm.n }} runs)</tspan></text>
          <text :x="x(0, arm) + 26" :y="y(index) + 45" text-anchor="start" class="unchanged-label">{{ arm.unchanged }} unchanged</text>
          <circle :cx="x(0, arm)" :cy="y(index)" :r="Math.sqrt(42 + arm.unchanged * 14) * .8" :fill="colors[arm.arm]" stroke="white" :data-unchanged="arm.unchanged">
            <title>{{ arm.unchanged }} unchanged runs</title>
          </circle>
          <circle v-for="point in arm.points.filter(point => value(point) != null && value(point) !== 0)" :key="point.run" :data-run="point.run" :data-percent="point.percent" :data-absolute="absolute ? point.absolute : undefined"
            class="jump-dot" role="button" tabindex="0" :aria-label="`Show ${tooltip(point, arm.arm)}`"
            :aria-describedby="popup?.point.run === point.run && popup.arm === arm.arm ? popupId : undefined"
            @mouseenter="showPopup($event, point, arm.arm)" @mouseleave="hidePopup"
            @focus="showPopup($event, point, arm.arm)" @blur="hidePopup"
            @click="jump(point)" @keydown.enter.prevent="jump(point)" @keydown.space.prevent="jump(point)"
            :cx="x(value(point), arm)" :cy="y(index) + jitter(point.run)" r="6" :fill="colors[arm.arm]" stroke="white" />
          <template v-if="mean(arm) != null">
          <line :x1="x(mean(arm), arm)" :x2="x(mean(arm), arm)" :y1="y(index) - 55" :y2="y(index) + 25" stroke="#111" stroke-width="4" />
          <text :x="x(mean(arm), arm) + (x(mean(arm), arm) > 900 ? -13 : 13)" :text-anchor="x(mean(arm), arm) > 900 ? 'end' : undefined" :y="y(index) - 62" class="average">average {{ absolute ? change(arm.mean_absolute, arm.arm) : arm.arm === 'surprisal_density' ? percent(arm.mean_percent) : `+${Math.round(arm.mean_percent)}%` }} (mean {{ arm.arm === 'surprisal_density' ? score(arm.mean_final, arm.arm) : Math.round(arm.mean_final) }} → {{ arm.arm === 'surprisal_density' ? score(arm.mean_accepted, arm.arm) : Math.round(arm.mean_accepted) }} {{ unit(arm.arm) }})</text>
          </template>
        </g>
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
h2 { margin:0 0 10px; }
.plot { overflow-x:auto; }
svg { display:block;width:100%; }
svg text { font:20px sans-serif;fill:var(--viewer-text); }
svg .average, svg .unchanged-label { font-size:18px; }
svg .axis-label { font-size:18px; }
.unchanged-label { fill:var(--viewer-muted); }
.jump-dot { cursor:pointer; }
.jump-dot:focus-visible { outline:2px solid var(--viewer-text); outline-offset:3px; }
.advice-popup { position:fixed; z-index:1000; pointer-events:none; box-sizing:border-box; width:min(440px, calc(100vw - 16px)); max-height:calc(100vh - 16px); overflow:auto; padding:14px; border:1px solid var(--viewer-border); border-radius:8px; background:var(--viewer-surface); color:var(--viewer-text); box-shadow:0 4px 18px #0003; overflow-wrap:anywhere; }
.advice-popup header { margin-bottom:12px; font-size:13px; }
.advice-popup pre { margin:6px 0 14px; white-space:pre-wrap; font-family:monospace; }
.advice-popup pre:last-child { margin-bottom:0; }
</style>
