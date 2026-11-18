import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
import {createSSRApp,h} from 'vue'
import {renderToString} from 'vue/server-renderer'

const decode=html=>html.replace(/<!--[\s\S]*?-->/g,'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&')
test('T content parts and U reasoning render unchanged while headers remain raw',async()=>{
  const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false},plugins:[{
    name:'panel-test-chrome',enforce:'pre',transform(code,id){if(id.endsWith('/ContentPanel.vue'))return '<script setup>defineProps({title:String,metadata:Object})</script><template><section :data-metadata="JSON.stringify(metadata)"><slot /></section></template>'},
  },vue()]})
  try {
    const {default:Message}=await server.ssrLoadModule('/src/components/TranscriptMessage.vue')
    const raw=await readFile(new URL('./fixtures/lucky-sunset-u.jsonl',import.meta.url),'utf8')
    const lines=raw.split('\n');if(lines.at(-1)==='')lines.pop()
    lines.push('', '{"role":', '{"role":"system","content":"repeat\\n\\n"}', '{"role":"system","content":"repeat\\n\\n"}', '{"message":{"role":"assistant","content":[{"type":"text","text":"unchanged"}]}}')
    const render=async(text,uView,part='')=>{
      const html=await renderToString(createSSRApp({render:()=>h(Message,{text,uView,part,label:'record',stateKey:'test'})}))
      return [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map(match=>decode(match[1]))
    }
    for(const line of lines) {
      let record;try{record=JSON.parse(line)}catch{}
      const message=record?.message??record
      if(typeof message?.content==='string')assert.deepEqual(await render(line,false),[message.content])
      else if(!message?.content)assert.deepEqual(await render(line,false),[line])
      if(typeof record?.content!=='string')continue
      if(record.role==='assistant'&&record.reasoning){assert.deepEqual(await render(line,true,'A'),[record.reasoning]);assert.deepEqual(await render(line,true,'B'),[record.content])}
      else assert.deepEqual(await render(line,true),[record.content])
    }
    const parts=[{type:'text',text:'first\n\n'}, {type:'thinking',thinking:''}, {type:'toolCall',id:'tool-1',arguments:{value:2}}, {type:'text',text:'  second '}, {type:'thinking',thinking:'last thought\n'}, {type:'toolResult',value:[1,2]}]
    parts[0].citation='source'; parts[1].thinkingSignature='signature'
    const nested=JSON.stringify({id:'row',content:'outer content retained',message:{role:'assistant',content:parts}})
    const html=await renderToString(createSSRApp({render:()=>h(Message,{text:nested,uView:false,part:'B'})}))
    const metadata=JSON.parse(decode(html.match(/data-metadata="([^"]*)"/)[1]))
    assert.equal(metadata.content,'outer content retained')
    assert.equal(metadata.message.content[0].citation,'source')
    assert.equal(metadata.message.content[1].thinkingSignature,'signature')
    assert.deepEqual(await render(nested,false,'A1'),[''])
    assert.deepEqual(await render(nested,false,'A2'),['last thought\n'])
    assert.deepEqual(await render(nested,false,'B'),['first\n\n',JSON.stringify(parts[2],null,2),'  second ',JSON.stringify(parts[5],null,2)])
  }finally{await server.close()}
})
