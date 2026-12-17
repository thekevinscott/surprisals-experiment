<script setup>
import {ref,watch} from 'vue'
import {rawFileUrl} from '../composables/staticResources.js'
const props=defineProps({url:String,source:String})
const href=ref(),error=ref('')
watch(()=>props.url,async(url,_,cleanup)=>{
  const controller=new AbortController()
  cleanup(()=>controller.abort())
  href.value=undefined;error.value=''
  try{const value=await rawFileUrl(url,controller.signal);if(!controller.signal.aborted)href.value=value}
  catch(e){if(!controller.signal.aborted)error.value=e.message}
},{immediate:true})
</script>
<template><a :href="href" target="_blank" rel="noopener" class="modal-action" :aria-label="`Open raw file in new tab: ${source}`" :title="error || `Open raw file: ${source}`">↗</a></template>
