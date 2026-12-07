<script setup>
defineProps({data: {type: Array, required: true}})
const score = value => value == null ? '—' : Number(value.toFixed(1)).toLocaleString()
const percent = value => value == null ? '—' : `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}%`
const x = (value, maximum) => 4 + value / (maximum || 1) * 92
</script>
<template>
  <figure class="score-change-chart" aria-label="Score change from final to accepted advice">
    <h2>Score change from final to accepted advice</h2>
    <div class="legend"><span><i class="final"></i>Final advice</span><span><i class="accepted"></i>Accepted advice</span></div>
    <div class="panels">
      <section v-for="panel in data" :key="panel.arm" :data-arm="panel.arm">
        <h3>{{ panel.arm === 'characters' ? 'Characters' : 'Surprisal (bits)' }}</h3>
        <p class="caption">{{ panel.n }} stepped back · median absolute change {{ score(panel.median_absolute) }} {{ panel.arm === 'characters' ? 'characters' : 'bits' }} · median relative change {{ percent(panel.median_relative) }}. {{ panel.omitted }} runs at 0 steps omitted.</p>
        <div class="rows">
          <div class="axis"><span></span><span class="scale"><span>0</span><span>{{ score(panel.maximum) }} {{ panel.arm === 'characters' ? 'characters' : 'bits' }}</span></span><span>Final → accepted (change)</span></div>
          <div v-for="row in panel.rows" :key="row.run" class="score-row" :title="row.run" :data-run="row.run">
            <span>{{ row.problem }} · {{ row.steps_back }} {{ row.steps_back === 1 ? 'step' : 'steps' }}</span>
            <svg viewBox="0 0 100 24" preserveAspectRatio="none" role="img" :aria-label="`${row.problem}: ${score(row.final)} to ${score(row.accepted)}`">
              <title>{{ row.run }}</title>
              <line :x1="x(row.final, panel.maximum)" :x2="x(row.accepted, panel.maximum)" y1="12" y2="12" stroke="var(--viewer-muted)" vector-effect="non-scaling-stroke" />
              <line :x1="x(row.final, panel.maximum)" :x2="x(row.final, panel.maximum)" y1="12" y2="12" stroke="#3b82f6" stroke-width="8" stroke-linecap="round" vector-effect="non-scaling-stroke" />
              <line :x1="x(row.accepted, panel.maximum)" :x2="x(row.accepted, panel.maximum)" y1="12" y2="12" stroke="#f59e0b" stroke-width="8" stroke-linecap="round" vector-effect="non-scaling-stroke" />
            </svg>
            <span class="numbers">{{ score(row.final) }} → {{ score(row.accepted) }} ({{ percent(row.relative_change) }})</span>
          </div>
        </div>
      </section>
    </div>
    <figcaption>Relative change = (accepted − final) / final. Rows sorted by steps back, then relative change, descending.</figcaption>
  </figure>
</template>
<style scoped>
.score-change-chart { margin:0 0 24px; }
h2 { margin-top:0; }
h3 { margin:8px 0; }
.legend, .legend span { display:flex;align-items:center;gap:8px; }
.legend { gap:20px;font-size:14px; }
.legend i { width:8px;height:8px;border-radius:50%; }
.final { background:#3b82f6; }
.accepted { background:#f59e0b; }
.panels { display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px; }
.caption, figcaption, .axis { font-size:12px;color:var(--viewer-muted); }
.caption { line-height:1.5; }
.rows { overflow-x:auto; }
.score-row, .axis { display:grid;grid-template-columns:98px minmax(90px,1fr) 170px;gap:8px;align-items:center;min-width:390px; }
.score-row { font-size:12px;border-bottom:1px solid var(--viewer-border);min-height:27px; }
svg { display:block;width:100%;height:24px; }
.scale { display:flex;justify-content:space-between;padding:0 4%; }
.numbers { font-variant-numeric:tabular-nums;white-space:nowrap; }
figcaption { margin-top:12px; }
@media (max-width:1000px) { .panels { grid-template-columns:1fr; } }
</style>
