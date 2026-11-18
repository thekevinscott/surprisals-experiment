<script setup>
defineProps({turns:Array, loaded:Boolean, label:String})
const selected = defineModel({type:Number})
defineEmits(['activate'])
</script>
<template>
  <div v-if="turns.length > 0" class="advice-scrubber">
    <input type="range" min="0" :max="turns.length - 1" step="1" :value="selected"
      @input="selected = Number($event.target.value)"
      :disabled="loaded && turns.length === 1" :aria-label="label" :aria-valuetext="`Turn ${turns[selected]}`"
      @focus="$emit('activate')" @pointerdown="$emit('activate')" />
  </div>
</template>
<style scoped>
.advice-scrubber { margin-top:12px; }
input { display:block; width:100%; margin:0; accent-color:var(--viewer-link); }
</style>
