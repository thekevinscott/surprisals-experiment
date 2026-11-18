<script setup>
import {computed, nextTick, ref, watch} from 'vue'
const props = defineProps({text: String, position: Number})
const lines = computed(() => props.text.split('\n'))
const selected = ref(null)
watch(() => [props.text, props.position], async () => {
  await nextTick()
  selected.value?.scrollIntoView({block: 'center'})
}, {immediate: true})
</script>
<template><pre class="raw-transcript"><template v-for="(line, index) in lines" :key="index"><span :ref="el => {if (index === position) selected = el}" :data-line="index" :class="{selected: index === position}">{{ line }}</span>{{ index < lines.length - 1 ? '\n' : '' }}</template></pre></template>
<style scoped>
.raw-transcript { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; margin: 0; }
.selected { background: var(--viewer-gray); outline: 1px solid var(--viewer-border); }
</style>
