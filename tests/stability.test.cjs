const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const source=fs.readFileSync(path.join(__dirname,'../sketch.js'),'utf8');

function harness(overrides={}){
  const actions=[],timers=new Map();
  let nextTimer=0;
  const gl={MAX_TEXTURE_SIZE:1,MAX_RENDERBUFFER_SIZE:2,MAX_VIEWPORT_DIMS:3,
    getParameter:x=>x===3?[8192,8192]:8192,isContextLost:()=>false};
  const sandbox={
    window:{innerWidth:400},WEBGL:'webgl',console:{error(){},warn(){}},width:960,height:720,drawingContext:gl,
    URL:{createObjectURL:()=> 'blob:photo',revokeObjectURL:u=>actions.push(['revoke',u])},
    setTimeout:fn=>{timers.set(++nextTimer,fn);return nextTimer;},
    clearTimeout:id=>timers.delete(id),
    requestAnimationFrame:fn=>{actions.push(['frame',fn]);return 1;},
    resizeCanvas:(w,h)=>{sandbox.width=w;sandbox.height=h;},
    shader(){},clear(){},plane(){},resetShader(){},
    navigator:{},File:class{constructor(parts,name){this.name=name;}},
    document:{documentElement:{dataset:{}},createElement:()=>({click(){actions.push(['download',this.download]);},remove(){}}),body:{appendChild(){}}},
    ...overrides
  };
  const ctx=vm.createContext(sandbox);
  vm.runInContext(source+`\nwindow.test={APP,IDS,VERT,HALO_FRAG,SMOKE_FRAG,VEIL_FRAG,PRISM_FRAG,SPECTRA,makeRecipe,setUniforms,
  defaults:APP.params,handleFile,saveHighRes,setMode,reveal,goBack,setBusy,validateExportSize,deliverImage,canvasToBlob,bindSlider,windowResized,
  setUI:value=>ui=value};`,ctx);
  const t=ctx.window.test;
  const el=()=>({disabled:false,hidden:true,value:'',textContent:'',setAttribute(){},classList:{toggle(){}}});
  const ui=Object.fromEntries(Array.from(t.IDS,x=>[x,el()]));
  ui.modeButtons=Array.from(['HALO','VEIL','SMOKE','PRISM'],mode=>({...el(),dataset:{mode}}));
  t.setUI(ui);t.APP.ready=true;t.APP.shaders={HALO:{},VEIL:{},SMOKE:{},PRISM:{}};
  t.APP.recipe=t.makeRecipe('HALO');
  return {t,ui,ctx,actions,timers,gl};
}

test('SMOKE, VEIL, vertex shader, spectra, recipe algorithm and defaults remain byte-identical',()=>{
  const {t}=harness();
  const baseline={
    VERT:'a5bb13f3968d0a43b2fee98347cf87464b08b8a984cc27772931ecf0bebbd4dd',
    SMOKE_FRAG:'39eca8d9d7353bbdaf50648909b1da2484060f5f39687fce4af0f4bc8a1386c9',
    VEIL_FRAG:'d33b00c4f3488d910e9d8568c232920dcf0ecfb6fd5964424cec97a059af7322',
    SPECTRA:'a64373da2e8e14cc954594b670430665ebcc92fbd6be282c3c911a947846002e',
    makeRecipe:'755a8617b183e92334693e1108f74bd881485f7fba4a12d5a180cf2aba849bba',
    defaults:'52da17f29f14f714b841b0af789c311ebea633cbbe94da7ee211fa7dbebe6cc3'
  };
  for(const [key,hash] of Object.entries(baseline)){
    const v=t[key];
    assert.equal(createHash('sha256').update(typeof v==='string'?v:typeof v==='function'?v.toString():JSON.stringify(v)).digest('hex'),hash,key);
  }
});

test('photo loading resets picker, locks input, restores controls on failure and keeps previous photo',()=>{
  let fail;
  const h=harness({loadImage:(_url,_ok,bad)=>{fail=bad;}});
  const {t,ui,actions}=h;const previous={width:10,height:10};t.APP.source=previous;
  const input={files:[{name:'photo.jpg',type:'image/jpeg'}],value:'photo.jpg'};
  t.handleFile({target:input});
  assert.equal(input.value,'');assert.equal(t.APP.busy,true);assert.equal(ui.saveButton.disabled,true);
  assert.ok(ui.modeButtons.every(b=>b.disabled));
  t.reveal();t.setMode('VEIL');assert.equal(t.APP.mode,'HALO');assert.equal(t.APP.history.length,0);
  fail();
  assert.equal(t.APP.source,previous);assert.equal(t.APP.busy,false);assert.equal(ui.saveButton.disabled,false);
  assert.equal(ui.errorPanel.hidden,false);assert.deepEqual(actions,[['revoke','blob:photo']]);
});

test('photo timeout rejects late callbacks and a successful retry clears the error',()=>{
  let ok;
  const h=harness({loadImage:(_u,success)=>{ok=success;}});
  const {t,ui,timers}=h;
  const input={files:[{name:'photo.png',type:''}],value:'photo.png'};
  t.handleFile({target:input});const late=ok;Array.from(timers.values())[0]();
  assert.equal(t.APP.busy,false);assert.equal(t.APP.source,null);
  late({width:10,height:10});assert.equal(t.APP.source,null);
  t.handleFile({target:input});assert.equal(ui.errorPanel.hidden,true);
  ok({width:200,height:100});assert.equal(t.APP.source.width,200);
  assert.equal(t.APP.busy,false);assert.equal(ui.saveButton.disabled,false);
});

test('oversize texture is rejected before replacing the previous photo',()=>{
  const h=harness({loadImage:(_u,ok)=>ok({width:9000,height:5000})});
  const {t,ui}=h;const previous={width:100,height:100};t.APP.source=previous;
  t.handleFile({target:{files:[{name:'large.jpg',type:'image/jpeg'}],value:'x'}});
  assert.equal(t.APP.source,previous);assert.equal(t.APP.busy,false);assert.match(ui.errorDetail.textContent,/texture limit/);
});

test('export size limit rejects safely before allocating graphics',async()=>{
  const {t,ui,gl}=harness({createGraphics:()=>{assert.fail('must not allocate');}});
  gl.getParameter=x=>x===3?[2048,2048]:2048;
  t.APP.source={width:100,height:100};ui.exportSize.value='3200';
  await t.saveHighRes();
  assert.equal(t.APP.busy,false);assert.equal(ui.saveButton.disabled,false);
  assert.match(ui.errorDetail.textContent,/smaller SIZE/);
});

test('share failure falls back to download; cancelling share does not download',async()=>{
  const navigator={canShare:()=>true,share:async()=>{throw new Error('activation expired');}};
  const {t,actions}=harness({navigator});
  await t.deliverImage({size:8},'one.png');assert.deepEqual(actions,[['download','one.png']]);
  navigator.share=async()=>{throw Object.assign(new Error('cancel'),{name:'AbortError'});};
  await t.deliverImage({size:8},'two.png');assert.deepEqual(actions,[['download','one.png']]);
});

test('empty PNG encoding rejects instead of delivering an invalid file',async()=>{
  const {t}=harness();
  await assert.rejects(t.canvasToBlob({toBlob:fn=>fn({size:0})},'image/png'),/Export failed/);
});

test('busy lock defers resize and prevents history or source changes',()=>{
  const {t,ui}=harness();t.APP.source={width:1600,height:1000};
  t.setBusy(true);t.windowResized();assert.equal(t.APP.resizePending,true);
  t.reveal();assert.equal(t.APP.history.length,0);
  t.setBusy(false);assert.equal(t.APP.resizePending,false);assert.equal(ui.saveButton.disabled,false);
});

test('successful export removes temporary graphics before opening share',async()=>{
  const log=[];
  const h=harness({setTimeout:(fn,ms)=>ms===80?(queueMicrotask(fn),1):2,clearTimeout(){},
    navigator:{canShare:()=>true,share:async()=>log.push('share')},
    createGraphics:()=>({
      drawingContext:h.gl,canvas:{toBlob:fn=>fn({size:50})},
      pixelDensity(){},noStroke(){},createShader:()=>({setUniform(){}}),shader(){},clear(){},plane(){},resetShader(){},
      remove(){log.push('remove');}
    })
  });
  const {t,ui}=h;t.APP.source={width:100,height:80};ui.exportSize.value='1800';
  await t.saveHighRes();assert.deepEqual(log,['remove','share']);assert.equal(t.APP.busy,false);assert.equal(ui.saveButton.disabled,false);
});

test('service worker deletes only old Dream Catalogue caches and ignores unrelated requests',async()=>{
  const handlers={},deleted=[],put=[];
  const scope='https://example.test/dream-catalogue/';
  const cache={match:async()=>undefined,put:async(...args)=>put.push(args),addAll:async()=>{}};
  const self={registration:{scope},location:new URL(scope),clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener:(k,fn)=>handlers[k]=fn};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8'),{self,URL,Set,Response,console,caches:{
    open:async()=>cache,keys:async()=>['dream-catalogue-v0.2.11','dream-catalogue-v0.2.8.5','another-project'],delete:async k=>deleted.push(k)
  },fetch:async()=>({ok:false,status:404})});
  let promise;
  handlers.activate({waitUntil:p=>promise=p});await promise;
  assert.deepEqual(deleted,['dream-catalogue-v0.2.11']);
  let handled=false;
  handlers.fetch({request:{method:'GET',url:scope+'unknown.txt'},respondWith:()=>handled=true});assert.equal(handled,false);
  handlers.fetch({request:{method:'GET',url:scope+'sketch.js'},respondWith:p=>promise=p});
  assert.equal((await promise).status,404);assert.deepEqual(put,[]);
});

test('VEIL and SMOKE retain distinct material fields and fixed photo sampling',()=>{
  const {t}=harness();
  assert.match(t.SMOKE_FRAG,/float smokeTrail\(/);
  assert.match(t.VEIL_FRAG,/vec3 interferenceGain\(/);
  assert.doesNotMatch(t.SMOKE_FRAG,/interferenceGain/);
  assert.doesNotMatch(t.VEIL_FRAG,/smokeTrail/);
  for(const shader of [t.SMOKE_FRAG,t.VEIL_FRAG]){
    const main=shader.slice(shader.lastIndexOf('void main()'));
    // The only RGB image sample in main() is the original pixel; neighbors are
    // converted to scalar illumination, never composited as image details.
    assert.equal((main.match(/texM\(/g)||[]).length,1);
    assert.match(main,/vec3 base=texM\(uv\)/);
    assert.match(shader,/float diffuseLight\(/);
    assert.match(main,/gl_FragColor=vec4\(base,1.0\);return/);
    assert.doesNotMatch(main,/sampleBlur|ldisp|vec3 warped/);
  }
});

test('HALO and PRISM receive existing recipe families and palettes, without changing SMOKE and VEIL uniform values',()=>{
  const {t}=harness();
  for(const mode of ['HALO','PRISM','SMOKE','VEIL']){
    t.APP.mode=mode;t.APP.recipe=t.makeRecipe(mode);
    const values={};
    t.setUniforms({setUniform:(k,v)=>{values[k]=v;}},420,520,mode);
    for(const key of ['r0','c0','c1','c2','c3'])assert.deepEqual(values['u'+key.toUpperCase()],t.APP.recipe[key]);
    if(mode==='SMOKE'||mode==='VEIL')for(const key of ['r1','r2'])assert.deepEqual(values['u'+key.toUpperCase()],t.APP.recipe[key]);
  }
});
test('HALO retains the original profile and PRISM separates projected light only',()=>{
  const {t}=harness();
  assert.match(t.HALO_FRAG,/float developed=step\(\.20,uR0.x\)/);
  assert.match(t.HALO_FRAG,/float leakProfile/);
  assert.match(t.PRISM_FRAG,/float causticProfile/);
  assert.match(t.PRISM_FRAG,/float fanProfile/);
  assert.match(t.PRISM_FRAG,/float ghostProfile/);
  const main=t.PRISM_FRAG.slice(t.PRISM_FRAG.lastIndexOf('void main()'));
  assert.equal((main.match(/\btex\(/g)||[]).length,1);
  assert.match(main,/vec3 base=tex\(uv\)/);
  assert.doesNotMatch(main,/texM\(|vec3 refr/);
  assert.match(main,/softHighlight\(uv[+-]v[0-2]/);
});
