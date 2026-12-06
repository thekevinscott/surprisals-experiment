import {createRouter,createWebHashHistory,createMemoryHistory} from 'vue-router'
import {scrollBehavior,pageReady,pageRestoring} from './composables/pageScroll.js'
const component=typeof window==='undefined'?{render:()=>null}:()=>import('./App.vue')
export const router=createRouter({
  history:typeof window==='undefined'?createMemoryHistory():createWebHashHistory(),
  scrollBehavior,
  routes:[
    {path:'/',redirect:'/dashboard'},
    {path:'/dashboard',name:'dashboard',component},
    {path:'/graphs',name:'graphs',component},
    {path:'/advice',name:'advice',component},
    {path:'/studies',name:'studies',component,meta:{study:true}},
    {path:'/studies/screen',name:'screen',component,meta:{study:true}},
    {path:'/studies/how-chains-compress',name:'how-chains-compress',component,meta:{study:true}},
    {path:'/studies/text-features',name:'text-features',component,meta:{study:true}},
    {path:'/studies/bits-against-characters',name:'bits-against-characters',component,meta:{study:true}},
    {path:'/studies/reliability-at-length',name:'reliability-at-length',component,meta:{study:true}},
    {path:'/studies/guess-the-arm',name:'guess-the-arm',component,meta:{study:true}},
    ...['','/window/:window','/window/:window/fork/:fork','/window/:window/fork/:fork/turn/:turn'].map((suffix,index)=>({path:`/run/:id${suffix}`,name:['run','window','fork','turn'][index],component,meta:{run:true}})),
    {path:'/files/:name(.*)',name:'file',component},
  ],
})
router.beforeEach((to,from)=>{
  if(to.path!==from.path){
    pageReady.value=false;pageRestoring.value=true
    const persisted = {}
    for (const key of ['chart:legend', 'table:dashboard:sort', 'table:advice:sort']) {
      if (to.query[key] == null && from.query[key] != null) persisted[key] = from.query[key]
    }
    if (Object.keys(persisted).length) return {path:to.path, hash:to.hash, query:{...to.query, ...persisted}}
  }
})
export const fileLink=(src,name,line)=>router.resolve({name:'file',params:{name},query:{src,...(line?{line:String(line)}:{})}}).href
export function resolveFile(url) {
  const route=router.resolve(new URL(url,location.href).hash.slice(1))
  return route.name==='file'?{name:route.params.name,...route.query}:null
}
