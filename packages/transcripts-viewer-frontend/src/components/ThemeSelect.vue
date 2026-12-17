<script setup>
import {useColorMode} from '@vueuse/core'
import Select from 'primevue/select'
const mode=useColorMode({storageKey:'viewer-color-scheme',emitAuto:true,modes:{light:'',dark:'app-dark'}})
const options=[{label:'System',value:'auto'},{label:'Light',value:'light'},{label:'Dark',value:'dark'}]
</script>
<template>
  <Select v-model="mode" :options="options" option-label="label" option-value="value"
    size="small" aria-label="Color theme" :title="`Color theme: ${options.find(option => option.value === mode)?.label}`"
    :pt="{dropdown: {style: 'display: none'}}">
    <template #value>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <template v-if="mode === 'auto'">
          <rect x="3" y="4" width="18" height="13" rx="2" />
          <path d="M12 17v4M8 21h8" />
        </template>
        <template v-else-if="mode === 'light'">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
        </template>
        <path v-else d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />
      </svg>
    </template>
  </Select>
</template>
