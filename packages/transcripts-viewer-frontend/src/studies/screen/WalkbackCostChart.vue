<script setup>
defineProps({data: {type: Array, required: true}})
const colors = {characters:'#3b82f6', surprisal:'#f59e0b'}
const unit = arm => arm === 'characters' ? 'characters' : 'bits'
const x = percent => 300 + percent / 125 * 1050
const y = index => 110 + index * 170
const score = value => Number(value.toFixed(1)).toLocaleString()
const tooltip = (point, arm) => `${point.problem} · ${point.run} · ${point.steps_back} steps back · ${score(point.final)} → ${score(point.accepted)} ${unit(arm)}`
let jumpFrame
const jump = point => {
  const cell = document.getElementById(`screen-run-${point.run}`)?.closest('td')
  if (!cell) return
  cancelAnimationFrame(jumpFrame)
  for (const animation of cell.getAnimations()) animation.cancel()
  const center = () => cell.scrollIntoView({behavior:'instant', block:'center'})
  center()
  let started
  const settle = now => {
    started ??= now
    center()
    // Lazy advice graphs change row heights after the jump.
    if (now - started < 2000) jumpFrame = requestAnimationFrame(settle)
    else cell.animate([{backgroundColor:'#fef08a'}, {backgroundColor:'transparent'}], {duration:2000, easing:'ease-out'})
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
  <figure class="walkback-cost-chart" aria-label="Cost of the walk-back: advice score, final vs accepted">
    <h2>Cost of the walk-back: advice score, final vs accepted</h2>
    <div class="plot">
      <svg viewBox="0 0 1400 440" role="group" aria-label="Percent increase in advice score from final to accepted, by arm">
        <g v-for="tick in [0,25,50,75,100,125]" :key="tick">
          <line :x1="x(tick)" :x2="x(tick)" y1="0" y2="380" stroke="var(--viewer-border)" />
          <text :x="x(tick)" y="407" text-anchor="middle">{{ tick ? '+' : '' }}{{ tick }}%</text>
        </g>
        <line x1="115" x2="1390" y1="380" y2="380" stroke="var(--viewer-text)" />
        <g v-for="(arm, index) in data" :key="arm.arm" :data-arm="arm.arm">
          <text x="65" :y="y(index) - 5" text-anchor="middle">{{ arm.arm === 'characters' ? 'Characters' : 'Surprisal' }}<tspan x="65" dy="24">({{ arm.n }} runs)</tspan></text>
          <text x="274" :y="y(index) + 5" text-anchor="end" class="unchanged-label">{{ arm.unchanged }} unchanged</text>
          <circle :cx="x(0)" :cy="y(index)" :r="Math.sqrt(42 + arm.unchanged * 14) * .8" :fill="colors[arm.arm]" stroke="white" :data-unchanged="arm.unchanged">
            <title>{{ arm.unchanged }} unchanged runs</title>
          </circle>
          <circle v-for="point in arm.points.filter(point => point.percent !== 0)" :key="point.run" :data-run="point.run" :data-percent="point.percent"
            class="jump-dot" role="button" tabindex="0" :aria-label="`Show ${tooltip(point, arm.arm)}`"
            @click="jump(point)" @keydown.enter.prevent="jump(point)" @keydown.space.prevent="jump(point)"
            :cx="x(point.percent)" :cy="y(index) + jitter(point.run)" r="6" :fill="colors[arm.arm]" stroke="white">
            <title>{{ tooltip(point, arm.arm) }}</title>
          </circle>
          <line :x1="x(arm.mean_percent)" :x2="x(arm.mean_percent)" :y1="y(index) - 55" :y2="y(index) + 55" stroke="#111" stroke-width="4" />
          <text :x="x(arm.mean_percent) + 13" :y="y(index) - 62" class="average">average +{{ Math.round(arm.mean_percent) }}% (mean {{ Math.round(arm.mean_final) }} → {{ Math.round(arm.mean_accepted) }} {{ unit(arm.arm) }})</text>
        </g>
        <text x="750" y="435" text-anchor="middle" class="axis-label">How much higher the accepted advice's score is than the final advice's (each dot is one run)</text>
      </svg>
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
svg .axis-label { font-size:18px; }
.unchanged-label { fill:var(--viewer-muted); }
.jump-dot { cursor:pointer; }
.jump-dot:focus-visible { outline:2px solid var(--viewer-text); outline-offset:3px; }
</style>
