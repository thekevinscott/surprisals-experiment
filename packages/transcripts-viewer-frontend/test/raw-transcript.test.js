import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
import {createSSRApp, h} from 'vue'
import {renderToString} from 'vue/server-renderer'

const decode = html => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
test('raw transcript preserves repeated prompts, blank lines and incomplete records when highlighting a turn', async () => {
  const server = await createServer({configFile: false, optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true}, plugins: [vue()]})
  try {
    const {default: RawTranscript} = await server.ssrLoadModule('/src/components/RawTranscript.vue')
    const text = '{"role":"system","content":"<repeat> & preserve"}\n\n{"role":"system","content":"<repeat> & preserve"}\n{"role":"assistant","content":\n'
    const html = await renderToString(createSSRApp({render: () => h(RawTranscript, {text, position: 2})}))
    assert.equal(decode(html), text)
    assert.match(html, /data-line="2" class="selected"/)
  } finally {await server.close()}
})
