<script setup>
import {useContainerScroll} from '../composables/scrollPosition.js'
import { computed, inject, nextTick, onMounted, onBeforeUnmount, provide, ref, watch } from 'vue'
import {useJsonQuery} from '../composables/queryState.js'
import Panel from 'primevue/panel'
import SourceActions from './SourceActions.vue'
const props = defineProps({ summaryRight: Boolean, scrollKey:String,stickyHeader: Boolean, title: String, href: String, local: Boolean, metadata: Object, source: String, sourceLine: Number, summary: String, stateKey: String, expandedStateKey: String, preview: Boolean, expandLabel: String, collapseLabel: String, collapsible: { type: Boolean, default: true } })
const model = defineModel('expanded', { default: false })
const shared = inject('disclosureState', null)
const local = props.local || inject('localDisclosure', false)
provide('localDisclosure', local)
const parentPath = inject('disclosurePath', () => '')
const path = computed(() => `${parentPath()}/${props.stateKey ?? props.title}`)
provide('disclosurePath', () => path.value)
const defaultExpanded=model.value
const expanded=useJsonQuery(()=>`panel:${props.expandedStateKey ?? path.value}`,defaultExpanded)
watch(expanded, value => { model.value = value },{immediate:true})
const content = ref(null)
const inner = ref(null)
const visible = computed(() => expanded.value || props.preview || !props.collapsible)
const panel = ref(null)
if(props.scrollKey)useContainerScroll(props.scrollKey,computed(()=>panel.value?.$el.querySelector('.p-panel-content-container')))
const toggle = async () => {
  const element=panel.value?.$el
  const stuck=props.stickyHeader && expanded.value && element.querySelector('.p-panel-header').getBoundingClientRect().top > element.getBoundingClientRect().top+1
  expanded.value = !expanded.value
  if(stuck){await nextTick();element.scrollIntoView({block:'start',behavior:'instant'})}
}
let observer, frame
onMounted(() => {
  if (!shared) return
  observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => shared.measure(path.value, inner.value, inner.value.getBoundingClientRect().height))
  })
  observer.observe(inner.value)
})
onBeforeUnmount(() => { observer?.disconnect(); cancelAnimationFrame(frame); shared?.remove(path.value, inner.value) })
defineExpose({ toggle, setExpanded: value => { expanded.value = value } })
</script>
<template>
  <Panel ref="panel" :header="title" class="content-panel" :class="{'sticky-header':stickyHeader, 'summary-right':summaryRight}" :collapsed="!visible">
    <template #header="{id}"><div :id="id" class="panel-label" :class="{clickable: collapsible}" @click="event => {if (collapsible && !event.target.closest('a, button')) toggle()}"><button v-if="collapsible" type="button" class="accordion-toggle" :aria-expanded="expanded" :aria-controls="id.replace(/_header$/, '_content')" :aria-label="`${expanded ? 'Collapse' : 'Expand'} ${title}`" @click="toggle"><svg viewBox="0 0 12 12" aria-hidden="true" :class="{expanded}"><path d="m4 2 4 4-4 4" /></svg></button><strong><slot name="title">{{ title }}</slot></strong><a v-if="href" class="permalink" :href="href" :aria-label="`Link to ${title}`" :title="`Link to ${title}`">#</a><span v-if="summary || $slots.summary" class="panel-summary"><slot name="summary">{{ summary }}</slot></span><div v-if="$slots.preview" class="panel-preview" :class="{hidden: expanded}"><slot name="preview" /></div></div></template>
    <template #icons>
      <slot name="actions" />
      <SourceActions :state-key="href || source || path" :title="title" :metadata="metadata" :source="source" :source-line="sourceLine" />
    </template>
    <div ref="content" class="disclosure-body" :style="{ minHeight: visible && shared?.heights.get(path) ? `${shared.heights.get(path)}px` : undefined }">
      <div ref="inner" v-show="visible" class="box-content"><slot :expanded="expanded" :toggle="toggle" /></div>
    </div>
  </Panel>
</template>
<style scoped>
.content-panel { margin:0; min-width:0; --p-panel-header-padding:4px; --p-panel-content-padding:0 4px 4px; --p-panel-border-radius:6px; }
.sticky-header { scroll-margin-top:var(--transcript-nav-height, 0px); }
.sticky-header :deep(> .p-panel-header) { position:sticky;top:var(--transcript-nav-height, 0px);z-index:1;background:var(--p-panel-background, var(--viewer-surface));border-radius:var(--p-panel-border-radius) var(--p-panel-border-radius) 0 0; }
.summary-right .panel-preview { flex: 0 0 100%; opacity: 1; max-height: 24px; transition: opacity 180ms, max-height 180ms; }
.panel-preview.hidden { opacity: 0; max-height: 0; overflow: hidden; pointer-events: none; }
.panel-label { flex: 1; flex-wrap: wrap; align-items: flex-start; }
.summary-right .panel-label strong { flex: 1 0 auto; }
.summary-right .panel-summary { flex: 0 1 auto; margin-left: auto; justify-content: flex-end; text-align: right; }
.panel-preview { flex: 0 0 100%; opacity: 1; max-height: 24px; transition: opacity 180ms, max-height 180ms; }
.panel-preview.hidden { opacity: 0; max-height: 0; overflow: hidden; pointer-events: none; }
.panel-label { flex:1; display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; min-width:0; }
.permalink { color:var(--viewer-muted);text-decoration:none;font-size:12px; }
.panel-label strong { flex:1; font-size:12px; }
.panel-label.clickable { cursor: pointer; }
.panel-summary { min-width:0; max-width:100%; white-space:normal; overflow-wrap:anywhere; display:inline-flex; flex-wrap:wrap; align-items:center; gap:4px 8px; font-size:10px; color:var(--viewer-muted); }
.content-panel :deep(.p-panel-header-actions) { display:flex; align-items:center; }
.accordion-toggle { display:inline-flex; align-items:center; justify-content:center; flex:none; width:22px; height:22px; padding:0; border:0; background:none; color:var(--viewer-muted); cursor:pointer; align-self:center; }
.accordion-toggle svg { width:12px; height:12px; fill:none; stroke:currentColor; stroke-width:1.5; }
.accordion-toggle svg.expanded { transform:rotate(90deg); }
.accordion-toggle:focus-visible { outline:2px solid var(--viewer-link); outline-offset:1px; border-radius:2px; }

.disclosure-body { display:grid; grid-template-columns:minmax(0,1fr); align-content:start; }
.box-content { min-width:0; }
</style>
