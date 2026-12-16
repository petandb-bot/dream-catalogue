const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const modes=['HALO','PRISM','SMOKE','VEIL'];
const engineSource=mode=>fs.readFileSync(path.join(__dirname,'../engines',mode.toLowerCase()+'.js'),'utf8');
const appSource=fs.readFileSync(path.join(__dirname,'../sketch.js'),'utf8');
const source=modes.map(engineSource).join('\n')+'\n'+appSource;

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
  defaults:APP.params,handleFile,saveHighRes,setMode,reveal,goBack,setBusy,validateExportSize,deliverImage,isAppleMobile,savePhotoFromDialog,downloadPhotoFromDialog,closePhotoSave,canvasToBlob,bindSlider,windowResized,
  setUI:value=>ui=value};`,ctx);
  const t=ctx.window.test;
  const el=()=>({disabled:false,hidden:true,value:'',textContent:'',setAttribute(){},removeAttribute(k){delete this[k];},classList:{toggle(){}}});
  const dialog={open:false,showModal(){this.open=true;},close(){this.open=false;}};
  const ui=Object.fromEntries(Array.from(t.IDS,x=>[x,el()]));
  Object.assign(ui.photoSaveDialog,dialog);
  ui.modeButtons=Array.from(['HALO','VEIL','SMOKE','PRISM'],mode=>({...el(),dataset:{mode}}));
  t.setUI(ui);t.APP.ready=true;t.APP.shaders={HALO:{},VEIL:{},SMOKE:{},PRISM:{}};
  t.APP.recipe=t.makeRecipe('HALO');
  return {t,ui,ctx,actions,timers,gl};
}

test('vertex shader, spectra, recipe, save logic, uniforms and defaults remain byte-identical',()=>{
  const {t}=harness();
  const baseline={
    VERT:'a5bb13f3968d0a43b2fee98347cf87464b08b8a984cc27772931ecf0bebbd4dd',
    saveHighRes:'ae381f0f4702ce5e25de0b12ed4649bc272540635dd5ef212e072696e468ae71',
    deliverImage:'f11fe468760180f95947f8d7b3227550d562fc5ff79acc868a3efe27b07db25e',
    setUniforms:'4ace6f27a9b53c4854fe15c8a4ddcbbb6a9073c0e50c37e71972f84583ca5880',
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

test('desktop always downloads PNG without checking or invoking native share',async()=>{
  const navigator={userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',platform:'Win32',maxTouchPoints:10,
    canShare:()=>assert.fail('desktop must not check share'),share:()=>assert.fail('desktop must not share')};
  const {t,actions,ui}=harness({navigator});
  await t.deliverImage({size:8},'one.png');
  assert.deepEqual(actions,[['download','one.png']]);assert.equal(ui.photoSaveDialog.open,false);
});

test('macOS and Android download; desktop-class iPad is detected',()=>{
  for(const [navigator,expected] of [
    [{userAgent:'Macintosh; Intel Mac OS X',platform:'MacIntel',maxTouchPoints:0},false],
    [{userAgent:'Android',maxTouchPoints:5},false],
    [{userAgent:'iPhone'},true],
    [{userAgent:'iPad'},true],
    [{userAgent:'Macintosh; Intel Mac OS X',platform:'MacIntel',maxTouchPoints:5},true]
  ])assert.equal(harness({navigator}).t.isAppleMobile(),expected);
});

test('iPhone active save hands a PNG file to the native image menu; cancel never downloads',async()=>{
  const shared=[];
  const navigator={userAgent:'iPhone',userActivation:{isActive:true},canShare:()=>true,share:async data=>shared.push(data.files[0].name)};
  const {t,ui,actions}=harness({navigator});
  await t.deliverImage({size:8},'one.png');assert.deepEqual(shared,['one.png']);
  assert.deepEqual(actions,[]);assert.equal(ui.photoSaveDialog.open,false);
  navigator.share=async()=>{throw Object.assign(new Error('cancel'),{name:'AbortError'});};
  await t.deliverImage({size:8},'two.png');assert.deepEqual(actions,[]);assert.equal(ui.photoSaveDialog.open,false);
});

test('iOS expired activation retains the same PNG for a fresh Photos action',async()=>{
  const shared=[];
  const navigator={userAgent:'iPhone',userActivation:{isActive:false},canShare:()=>true,share:async data=>shared.push(data.files[0].name)};
  const {t,ui,actions,timers}=harness({navigator});
  await t.deliverImage({size:8},'original.png');assert.equal(ui.photoSaveDialog.open,true);
  assert.equal(ui.photoSavePreview.src,'blob:photo');assert.equal(ui.photoSaveButton.hidden,false);
  assert.deepEqual(shared,[]);
  navigator.userActivation.isActive=true;
  await t.savePhotoFromDialog();
  assert.deepEqual(shared,['original.png']);assert.equal(ui.photoSaveDialog.open,false);
  assert.equal(ui.photoSavePreview.src,undefined);assert.deepEqual(actions,[]);
  Array.from(timers.values()).forEach(fn=>fn());assert.deepEqual(actions,[['revoke','blob:photo']]);
});

test('cancel or sharing failure in iOS save dialog leaves exported PNG for retry or download',async()=>{
  const navigator={userAgent:'iPhone',userActivation:{isActive:true},canShare:()=>true,share:async()=>{throw new Error('activation expired');}};
  const {t,ui,actions}=harness({navigator});
  await t.deliverImage({size:8},'one.png');assert.equal(ui.photoSaveDialog.open,true);
  navigator.share=async()=>{throw Object.assign(new Error('cancel'),{name:'AbortError'});};
  await t.savePhotoFromDialog();assert.equal(ui.photoSaveDialog.open,true);assert.equal(ui.photoSaveButton.disabled,false);
  navigator.share=async()=>{throw new Error('blocked');};
  await t.savePhotoFromDialog();assert.match(ui.photoSaveHint.textContent,/Photos menu unavailable/);assert.deepEqual(actions,[]);
  t.downloadPhotoFromDialog();assert.deepEqual(actions,[['download','one.png']]);assert.equal(ui.photoSaveDialog.open,false);
});

test('iOS without file share exposes the full image and an explicit PNG download',async()=>{
  const {t,ui,actions}=harness({navigator:{userAgent:'iPhone',canShare:()=>false,share:()=>assert.fail('unsupported')}});
  await t.deliverImage({size:8},'one.png');
  assert.equal(ui.photoSaveDialog.open,true);assert.equal(ui.photoSaveButton.hidden,true);
  assert.match(ui.photoSaveHint.textContent,/Touch and hold/);assert.equal(ui.photoSavePreview.src,'blob:photo');
  t.closePhotoSave();assert.deepEqual(actions,[]);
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

test('successful export removes temporary graphics before opening iOS save menu',async()=>{
  const log=[];
  const h=harness({setTimeout:(fn,ms)=>ms===80?(queueMicrotask(fn),1):2,clearTimeout(){},
    navigator:{userAgent:'iPhone',userActivation:{isActive:true},canShare:()=>true,share:async()=>log.push('share')},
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
    open:async()=>cache,keys:async()=>['dream-catalogue-v0.2.11','dream-catalogue-v0.2.9.4','another-project'],delete:async k=>deleted.push(k)
  },fetch:async()=>({ok:false,status:404})});
  let promise;
  handlers.activate({waitUntil:p=>promise=p});await promise;
  assert.deepEqual(deleted,['dream-catalogue-v0.2.11']);
  let handled=false;
  handlers.fetch({request:{method:'GET',url:scope+'unknown.txt'},respondWith:()=>handled=true});assert.equal(handled,false);
  handlers.fetch({request:{method:'GET',url:scope+'sketch.js'},respondWith:p=>promise=p});
  assert.equal((await promise).status,404);assert.deepEqual(put,[]);
});

test('each optical engine lives in its own script, loaded before the app and precached',()=>{
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  const sw=fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8');
  for(const mode of modes){
    const file='./engines/'+mode.toLowerCase()+'.js';
    assert.ok(html.includes('src="'+file+'"'));
    assert.ok(html.indexOf('src="'+file+'"')<html.indexOf('src="./sketch.js"'));
    assert.ok(sw.includes("'"+file+"'"));
    const code=engineSource(mode);
    assert.ok(code.includes('const '+mode+'_FRAG ='));
    for(const other of modes.filter(m=>m!==mode))assert.ok(!code.includes(other+'_FRAG'));
    assert.ok(!appSource.includes('const '+mode+'_FRAG'));
    assert.ok(!code.includes('EDIT_HEADROOM'));
  }
});

test('all modes preserve the photo coordinates and only displace scalar illumination',()=>{
  const {t}=harness();
  for(const mode of modes){
    const shader=t[mode+'_FRAG'];
    const main=shader.slice(shader.lastIndexOf('void main()'));
    assert.equal((main.match(/\btexM?\(/g)||[]).length,1,mode);
    assert.match(main,/vec3 base=texM?\(uv\)/);
    assert.match(main,/gl_FragColor=vec4\(base,1.0\);return/);
    assert.doesNotMatch(main,/vec3 warped|vec3 refr|texture2D\(/);
  }
  assert.match(t.HALO_FRAG,/float y=lum\(tex\(uv\)\)/);
  assert.match(t.PRISM_FRAG,/float y=lum\(tex\(uv\)\)/);
  assert.match(t.SMOKE_FRAG,/float diffuseLight\(/);
  assert.match(t.SMOKE_FRAG,/lum\(tex\(anchor/);
  assert.equal((t.VEIL_FRAG.match(/texture2D\(/g)||[]).length,1);
  assert.match(t.VEIL_FRAG,/texture2D\(uTex,clamp\(uv,0.0,1.0\)\)/);
  assert.match(t.VEIL_FRAG,/float meteredLight\(/);
  assert.match(t.VEIL_FRAG,/lum\(tex\(anchor/);
});

test('HALO is halation; PRISM is irregular refraction; SMOKE is scatter; VEIL is latent exposure',()=>{
  const {t}=harness();
  const exclusive={
    HALO:['filmResponse','latentLight','sourceColorMix'],
    PRISM:['dispersedLight','wavelength','opticalVolume','diffractionSheet','causticField'],
    SMOKE:['smokeTrail','transmission','forwardScatter'],
    VEIL:['invisibleShadow','latentExposure','illuminationField']
  };
  for(const mode of modes){
    const shader=t[mode+'_FRAG'];
    for(const symbol of exclusive[mode])assert.ok(shader.includes(symbol),mode+' lacks '+symbol);
    for(const other of modes.filter(m=>m!==mode)){
      for(const symbol of exclusive[other].filter(s=>!['transmission','thickness'].includes(s)))assert.ok(!shader.includes(symbol),mode+' contains '+symbol);
    }
  }
  assert.match(t.SMOKE_FRAG,/base\*transmission\+scattered\*\(1.0-transmission\)/);
  assert.match(t.PRISM_FRAG,/vec3 scene=prismSourceColor\(base,prismColorResponse/);
  assert.match(t.VEIL_FRAG,/vec3 corrected=latentExposure\(base,/);
});

test('HALO restores stronger initial chemistry and three outside-frame exposures without shifted RGB',()=>{
  const {t}=harness();
  const shader=t.HALO_FRAG.replace(/\/\/[^\n]*/g,'');
  assert.match(shader,/float chemistry=sat\(uColor\*1.18\)/);
  assert.equal((shader.match(/float r[012]=exposureRay\(/g)||[]).length,3);
  assert.match(shader,/float sum=highlight\(uv,threshold\)/);
  assert.match(shader,/sum\+=highlight\(uv\+r\*d/);
  assert.doesNotMatch(shader,/vec3 (?:blurWide|warped)|sampleBlur12|texM\(/);
});

test('SMOKE has continuous vapor fields and fixed scalar light metering, without lattice masks or shifted image edges',()=>{
  const {t}=harness();
  const shader=t.SMOKE_FRAG.replace(/\/\/[^\n]*/g,'');
  assert.match(shader,/float vaporField\(vec2 p\)/);
  assert.doesNotMatch(shader,/\b(?:fract|floor|mod|step|hash21|noise2|fbm4|mirrorUV|texM)\s*\(/);
  assert.equal((shader.match(/texture2D\(/g)||[]).length,1);
  assert.match(shader,/return mix\(mix\(a,b,uv.x\),mix\(c,d,uv.x\),uv.y\)/);
  assert.match(shader,/float softCeiling=radiance-/);
});

test('VEIL combines independent REVEAL-wide shadow, crossed-light and counter-exposure families',()=>{
  const {t}=harness();
  const shader=t.VEIL_FRAG;
  assert.match(shader,/float shadowFamily=1.0-smoothstep\(\.27,\.36,uR0.w\)/);
  assert.match(shader,/float counterFamily=smoothstep\(\.62,\.72,uR0.w\)/);
  assert.match(shader,/float crossedFamily=1.0-shadowFamily-counterFamily/);
  assert.match(shader,/exposure=exposure\*shadowFamily\+crossedExposure\*crossedFamily\+counterExposure\*counterFamily/);
  assert.match(shader,/shadowDye\*shadowFamily\+crossedDye\*crossedFamily\+counterDye\*counterFamily/);
});

test('PRISM retains three optical volumes, irregular sheets and caustics without radial rings',()=>{
  const {t}=harness();
  const shader=t.PRISM_FRAG.replace(/\/\/[^\n]*/g,'');
  assert.equal((shader.match(/float z[012]=opticalVolume\(/g)||[]).length,3);
  assert.equal((shader.match(/float f[012]=diffractionSheet\(/g)||[]).length,3);
  assert.equal((shader.match(/float k[012]=causticField\(/g)||[]).length,3);
  assert.doesNotMatch(shader,/\b(?:prismArc|arcGlow|spectralRibbon|ringBright|length)\s*\(/);
  assert.doesNotMatch(shader,/\b(?:refr0|refr1|refr2|warped|texM)\b/);
  assert.match(shader,/float opticalSource\(vec2 uv\)\{float y=lum\(tex\(uv\)\)/);
  assert.match(shader,/float l0=dispersedLight\(c0/);
});

test('VEIL uses continuous tonal remapping and scene metering, not procedural boundaries or masking',()=>{
  const {t}=harness();
  const shader=t.VEIL_FRAG.replace(/\/\/[^\n]*/g,'');
  assert.doesNotMatch(shader,/\b(?:fract|floor|mod|step|hash21|noise2|fbm4|grain|mirrorUV|arcGlow|interferenceGain|spectralColor|fold0|lensC0|blob)\s*\(/);
  assert.doesNotMatch(shader,/\b(?:phase|veilRamp|thickness|absorption)\b/);
  assert.match(shader,/float shade=1.0-exp\(-shade0\*1.24-shade1\*\.77\)/);
  assert.match(shader,/return base\*gain\/\(vec3\(1.0\)\+base\*\(gain-vec3\(1.0\)\)\)/);
  assert.match(shader,/float colorHold=1.0-/);
  assert.match(shader,/float low=1.0-smoothstep\(\.10,\.68,y\)/);
});

test('HALO and PRISM receive existing recipe families and palettes, without changing the uniform bindings',()=>{
  const {t}=harness();
  for(const mode of ['HALO','PRISM','SMOKE','VEIL']){
    t.APP.mode=mode;t.APP.recipe=t.makeRecipe(mode);
    const values={};
    t.setUniforms({setUniform:(k,v)=>{values[k]=v;}},420,520,mode);
    for(const key of ['r0','c0','c1','c2','c3'])assert.deepEqual(values['u'+key.toUpperCase()],t.APP.recipe[key]);
    if(mode==='SMOKE'||mode==='VEIL')for(const key of ['r1','r2'])assert.deepEqual(values['u'+key.toUpperCase()],t.APP.recipe[key]);
  }
});
test('EDIT keeps the original 0–100 controls and sends normalized values to all shaders',()=>{
  const {t}=harness();
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  for(const [key,initial] of Object.entries(t.defaults)){
    assert.ok(html.includes('id="'+key+'Slider" type="range" min="0" max="100" value="'+initial+'"'));
  }
  t.APP.params={light:100,atmosphere:100,color:100,sourceColor:100};
  for(const mode of ['HALO','PRISM','SMOKE','VEIL']){
    t.APP.recipe=t.makeRecipe(mode);
    const values={};t.setUniforms({setUniform:(k,v)=>values[k]=v},420,520,mode);
    for(const k of ['uLight','uAtmosphere','uColor','uSourceColor'])assert.equal(values[k],1);
  }
});
