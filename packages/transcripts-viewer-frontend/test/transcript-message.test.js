import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
import {createSSRApp,h} from 'vue'
import {renderToString} from 'vue/server-renderer'

const decode=html=>html.replace(/<!--[\s\S]*?-->/g,'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&')
test('T lines remain verbatim and U reasoning/content render as separate unchanged panels',async()=>{
  const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false},plugins:[{
    name:'panel-test-chrome',enforce:'pre',transform(code,id){if(id.endsWith('/ContentPanel.vue'))return '<script setup>defineProps({title:String})</script><template><section><slot /></section></template>'},
  },vue()]})
  try {
    const {default:Message}=await server.ssrLoadModule('/src/components/TranscriptMessage.vue')
    const raw=await readFile(new URL('./fixtures/lucky-sunset-u.jsonl',import.meta.url),'utf8')
    const lines=raw.split('\n');if(lines.at(-1)==='')lines.pop()
    lines.push('', '{"role":', '{"role":"system","content":"repeat\\n\\n"}', '{"role":"system","content":"repeat\\n\\n"}', '{"message":{"role":"assistant","content":[{"type":"text","text":"unchanged"}]}}')
    const render=async(text,uView,part='')=>{
      const html=await renderToString(createSSRApp({render:()=>h(Message,{text,uView,part,label:'record',stateKey:'test'})}))
      assert.equal((html.match(/<pre\b/g)||[]).length,1)
      return decode(html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/)[1])
    }
    for(const line of lines) {
      assert.equal(await render(line,false),line)
      let record;try{record=JSON.parse(line)}catch{}
      if(typeof record?.content!=='string')continue
      if(record.role==='assistant'&&record.reasoning){assert.equal(await render(line,true,'A'),record.reasoning);assert.equal(await render(line,true,'B'),record.content)}
      else assert.equal(await render(line,true),record.content)
    }
  }finally{await server.close()}
})
