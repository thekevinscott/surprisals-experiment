<script setup>
import {computed} from 'vue'
import JsonContent from './JsonContent.vue'

const props = defineProps({text: String})
const cases = computed(() => {
  try {
    const data = JSON.parse(props.text)
    return Array.isArray(data.inputs) && Array.isArray(data.outputs) ? data : null
  } catch { return null }
})
const format = value => typeof value === 'string' ? value : JSON.stringify(value, null, 2)
</script>

<template>
  <table v-if="cases" class="input-output-table">
    <thead><tr><th scope="col">Input</th><th scope="col">Output</th></tr></thead>
    <tbody>
      <tr v-for="index in Math.max(cases.inputs.length, cases.outputs.length)" :key="index">
        <td><pre>{{ format(cases.inputs[index - 1]) }}</pre></td>
        <td><pre>{{ format(cases.outputs[index - 1]) }}</pre></td>
      </tr>
    </tbody>
  </table>
  <JsonContent v-else :text="text" />
</template>

<style scoped>
.input-output-table { width: 100%; table-layout: fixed; border-collapse: collapse; }
th, td { width: 50%; padding: 12px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--viewer-border); }
th { position: sticky; top: 0; background: var(--viewer-surface); }
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
</style>
