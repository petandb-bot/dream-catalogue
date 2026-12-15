'use strict';

window.DC_SCRIPT_LOADED = true;

const APP = {
  version: '0.2.9.3',
  mode: 'HALO',
  params: { light: 70, atmosphere: 82, color: 90, sourceColor: 18 },
  recipe: null,
  history: [],
  source: null,
  sourceName: '',
  shaders: {},
  ready: false,
  busy: false,
  contextLost: false,
  resizePending: false,
  previewFrame: 0
};

const IDS = [
  'openPhotoTop','openPhotoPrimary','photoInput','canvasMount','emptyState','revealButton','backButton','editToggle','editChevron','editPanel','saveButton',
  'lightSlider','lightValue','atmosphereSlider','atmosphereValue','colorSlider','colorValue','sourceColorSlider','sourceColorValue','exportSize','renderOverlay','renderLabel','statusText','variationMeta','errorPanel','errorDetail',
  'photoSaveDialog','photoSavePreview','photoSaveButton','photoSaveDownload','photoSaveClose','photoSaveHint'
];

const VERT = `
precision highp float;
attribute vec3 aPosition;
attribute vec2 aTexCoord;
uniform mat4 uModelViewProjectionMatrix;
varying vec2 vTexCoord;
void main(){vTexCoord=aTexCoord;gl_Position=uModelViewProjectionMatrix*vec4(aPosition,1.0);}`;

const SPECTRA = [
  {name:'XENON',       c0:[.34,.48,.88],c1:[.62,.82,1.00],c2:[.88,.94,1.00],c3:[.56,.78,1.00]},
  {name:'UV',          c0:[.46,.34,.78],c1:[.72,.56,.98],c2:[.94,.82,1.00],c3:[.68,.48,1.00]},
  {name:'MAGENTA',     c0:[.52,.32,.54],c1:[.96,.56,.78],c2:[1.00,.86,.92],c3:[1.00,.42,.72]},
  {name:'MERCURY',     c0:[.26,.50,.54],c1:[.54,.86,.74],c2:[.86,1.00,.90],c3:[.36,.94,.78]},
  {name:'SODIUM',      c0:[.44,.38,.28],c1:[.94,.68,.34],c2:[1.00,.92,.68],c3:[1.00,.62,.22]},
  {name:'CYAN BLEACH', c0:[.26,.50,.64],c1:[.44,.86,.94],c2:[.88,1.00,1.00],c3:[.18,.88,1.00]},
  {name:'GREEN CHEM',  c0:[.28,.46,.38],c1:[.58,.82,.56],c2:[.90,.98,.76],c3:[.42,.88,.54]},
  {name:'LAVENDER',    c0:[.40,.42,.68],c1:[.70,.68,.92],c2:[.96,.90,1.00],c3:[.74,.62,.98]},
  {name:'AMBER BURN',  c0:[.46,.34,.28],c1:[.88,.54,.36],c2:[1.00,.86,.72],c3:[1.00,.48,.24]},
  {name:'SILVER BLUE', c0:[.38,.46,.58],c1:[.68,.78,.88],c2:[.96,.98,1.00],c3:[.62,.78,.94]}
];

let ui = {};
let pendingPhotoSave = null;

function setup(){
  try{
    ui=bindUI();
    const c=createCanvas(960,720,WEBGL);
    c.parent('canvasMount');
    // GLが失われた場合は空の書き出しを防止する。復帰にはページの再読み込みが必要。
    c.elt.addEventListener('webglcontextlost',()=>{
      APP.contextLost=true;
      updateActionAvailability();
      showError(new Error('Graphics context lost. Reload Dream Catalogue to continue.'));
    });
    pixelDensity(Math.min(window.devicePixelRatio||1,2));
    noStroke();
    APP.shaders.HALO=createShader(VERT,HALO_FRAG);
    APP.shaders.VEIL=createShader(VERT,VEIL_FRAG);
    APP.shaders.SMOKE=createShader(VERT,SMOKE_FRAG);
    APP.shaders.PRISM=createShader(VERT,PRISM_FRAG);
    APP.recipe=makeRecipe(APP.mode);
    APP.ready=true;
    window.DC_BOOT_OK=true;
    wireUI();
    syncControls();
    setMode(APP.mode,false);
    background(0,0);
    noLoop();
  }catch(err){showError(err);}
}

function bindUI(){
  const out={};
  for(const id of IDS){
    const el=document.getElementById(id);
    if(!el) throw new Error('UI ERROR / HTML ELEMENT MISSING / '+id);
    out[id]=el;
  }
  out.modeButtons=[...document.querySelectorAll('.mode')];
  if(out.modeButtons.length!==4) throw new Error('UI ERROR / MODE BUTTONS');
  return out;
}

function wireUI(){
  ui.openPhotoTop.addEventListener('click',()=>{if(!APP.busy&&!APP.contextLost)ui.photoInput.click();});
  ui.openPhotoPrimary.addEventListener('click',()=>{if(!APP.busy&&!APP.contextLost)ui.photoInput.click();});
  ui.photoInput.addEventListener('change',handleFile);
  ui.modeButtons.forEach(btn=>btn.addEventListener('click',()=>setMode(btn.dataset.mode,true)));
  ui.revealButton.addEventListener('click',reveal);
  ui.backButton.addEventListener('click',goBack);
  ui.editToggle.addEventListener('click',toggleEdit);
  ui.saveButton.addEventListener('click',saveHighRes);
  ui.photoSaveButton.addEventListener('click',savePhotoFromDialog);
  ui.photoSaveDownload.addEventListener('click',downloadPhotoFromDialog);
  ui.photoSaveClose.addEventListener('click',closePhotoSave);
  ui.photoSaveDialog.addEventListener('close',()=>{if(!ui.photoSaveDialog.open)clearPhotoSave();});
  bindSlider(ui.lightSlider,ui.lightValue,'light');
  bindSlider(ui.atmosphereSlider,ui.atmosphereValue,'atmosphere');
  bindSlider(ui.colorSlider,ui.colorValue,'color');
  bindSlider(ui.sourceColorSlider,ui.sourceColorValue,'sourceColor');
}

function bindSlider(input,output,key){
  input.addEventListener('input',()=>{
    if(APP.busy||APP.contextLost)return;
    APP.params[key]=Number(input.value);output.value=input.value;
    // スライダーの連続イベントをフレーム単位にまとめる。描画内容は変更しない。
    if(!APP.previewFrame)APP.previewFrame=requestAnimationFrame(()=>{
      APP.previewFrame=0;renderPreview();
    });
  });
}

function syncControls(){
  for(const key of ['light','atmosphere','color','sourceColor']){
    ui[key+'Slider'].value=APP.params[key];
    ui[key+'Value'].value=APP.params[key];
  }
}

function handleFile(e){
  const file=e.target.files&&e.target.files[0];
  e.target.value=''; // 同じ写真の再選択でもchangeが発生するようにする。
  if(!file||APP.busy||APP.contextLost)return;
  if(file.type&&!file.type.startsWith('image/')){showError(new Error('Please choose an image file.'));return;}
  clearError();
  setBusy(true,'OPENING');
  let url,timeout,settled=false;
  // タイムアウト後の遅延コールバックも無視し、以前の写真を保持する。
  const finish=(err,img)=>{
    if(settled)return;
    settled=true;
    clearTimeout(timeout);
    if(url)URL.revokeObjectURL(url);
    try{
      if(err)throw err;
      if(APP.contextLost)throw new Error('Graphics context lost. Reload Dream Catalogue to continue.');
      if(!img||!img.width||!img.height)throw new Error('Image could not be opened.');
      const limit=drawingContext.getParameter(drawingContext.MAX_TEXTURE_SIZE);
      if(img.width>limit||img.height>limit)throw new Error('This photo exceeds the device texture limit ('+limit+' px). Choose a smaller photo.');
      const recipe=makeRecipe(APP.mode);
      fitPreviewCanvas(img.width,img.height);
      APP.source=img;
      APP.sourceName=file.name||'photo';
      APP.history=[];
      APP.recipe=recipe;
      ui.emptyState.hidden=true;
      ui.statusText.textContent='READY / '+APP.mode;
      updateVariation();
      renderPreview(true);
    }catch(error){showError(error);}
    finally{setBusy(false);}
  };
  try{
    url=URL.createObjectURL(file);
    timeout=setTimeout(()=>finish(new Error('Opening the photo timed out. Please try again.')),45000);
    loadImage(url,img=>finish(null,img),()=>finish(new Error('Image could not be opened. Choose a supported photo, such as JPEG or PNG.')));
  }catch(err){finish(err);}
}

function fitPreviewCanvas(w,h){
  const maxDim=window.innerWidth<821?1180:1500;
  const s=Math.min(1,maxDim/Math.max(w,h));
  const nextW=Math.max(2,Math.round(w*s)),nextH=Math.max(2,Math.round(h*s));
  if(width!==nextW||height!==nextH)resizeCanvas(nextW,nextH,true);
}

function setMode(mode,push=true){
  if(APP.busy||APP.contextLost||!APP.shaders[mode]) return;
  if(push&&APP.source) pushHistory();
  APP.mode=mode;
  APP.recipe=makeRecipe(mode);
  document.documentElement.dataset.mode=mode.toLowerCase();
  ui.modeButtons.forEach(b=>{const on=b.dataset.mode===mode;b.classList.toggle('active',on);b.setAttribute('aria-pressed',on?'true':'false');});
  ui.statusText.textContent=APP.source?'READY / '+mode:'READY / ADD A PHOTO';
  updateVariation();
  renderPreview();
}

function reveal(){
  if(APP.busy||APP.contextLost)return;
  if(!APP.source){ui.photoInput.click();return;}
  pushHistory();
  APP.recipe=makeRecipe(APP.mode);
  updateVariation();
  pulseButton();
  renderPreview();
}

function pushHistory(){
  APP.history.push({mode:APP.mode,params:{...APP.params},recipe:JSON.parse(JSON.stringify(APP.recipe))});
  if(APP.history.length>20) APP.history.shift();
  ui.backButton.disabled=APP.history.length===0;
}

function goBack(){
  if(APP.busy||APP.contextLost||!APP.history.length) return;
  const prev=APP.history.pop();
  APP.mode=prev.mode;APP.params={...prev.params};APP.recipe=prev.recipe;
  syncControls();
  document.documentElement.dataset.mode=APP.mode.toLowerCase();
  ui.modeButtons.forEach(b=>{const on=b.dataset.mode===APP.mode;b.classList.toggle('active',on);b.setAttribute('aria-pressed',on?'true':'false');});
  ui.backButton.disabled=APP.history.length===0;
  ui.statusText.textContent='READY / '+APP.mode;
  updateVariation();
  renderPreview();
}

function toggleEdit(){
  if(APP.busy||APP.contextLost)return;
  const open=ui.editPanel.hidden;
  ui.editPanel.hidden=!open;
  ui.editToggle.setAttribute('aria-expanded',open?'true':'false');
  ui.editChevron.textContent=open?'−':'＋';
}

function makeRecipe(mode){
  const rnd=()=>Math.random();const r=(a,b)=>a+(b-a)*rnd();
  const seed=rnd()*99.0;
  let pool=[0,1,2,3,4,5,6,7,8,9];
  if(mode==='HALO') pool=[0,1,2,4,5,7,8,9];
  if(mode==='VEIL') pool=[0,1,2,3,5,7,9];
  if(mode==='SMOKE') pool=[0,1,3,5,6,7,9];
  if(mode==='PRISM') pool=[0,1,2,3,5,7,8,9];
  const s=SPECTRA[pool[Math.floor(rnd()*pool.length)]];
  let h0,h1,h2,count;
  if(mode==='HALO'){h0=[r(.08,.94),r(.08,.94),r(.08,.92),rnd()];h1=[rnd(),rnd(),rnd(),rnd()];h2=[rnd(),rnd(),rnd(),rnd()];count=16;}
  else if(mode==='VEIL'){h0=[rnd(),r(.18,.98),r(.24,.98),rnd()];h1=[r(.10,.98),r(.12,.98),rnd(),r(.12,.98)];h2=[r(.10,.98),r(.10,.98),rnd(),r(.14,.98)];count=42;}
  else if(mode==='SMOKE'){h0=[r(.16,.94),r(.08,.94),r(.22,.98),rnd()];h1=[r(.16,.96),r(.20,.98),rnd(),r(.22,.98)];h2=[r(.14,.96),r(.14,.96),rnd(),r(.18,.98)];count=40;}
  else{h0=[rnd(),r(.52,1.0),r(.18,.98),rnd()];h1=[r(.52,1.0),r(.20,.98),rnd(),r(.18,.98)];h2=[r(.18,.98),r(.18,.98),rnd(),r(.18,.98)];count=48;}
  return {seed,h0,h1,h2,r0:[rnd(),rnd(),rnd(),rnd()],r1:[rnd(),rnd(),rnd(),rnd()],r2:[rnd(),rnd(),rnd(),rnd()],c0:s.c0,c1:s.c1,c2:s.c2,c3:s.c3,spectrum:s.name,id:Math.floor(rnd()*count)+1};
}

function updateVariation(){if(ui.variationMeta) ui.variationMeta.textContent='CATALOGUE / '+APP.mode+' / '+String(APP.recipe?.id||1).padStart(2,'0')+' / '+(APP.recipe?.spectrum||'—');}
function pulseButton(){ui.revealButton.animate?.([{transform:'translateX(0)'},{transform:'translateX(5px)'},{transform:'translateX(0)'}],{duration:180,easing:'ease-out'});}

function setUniforms(sh,w,h,mode=APP.mode){
  sh.setUniform('uTex',APP.source);sh.setUniform('uResolution',[w,h]);
  sh.setUniform('uLight',APP.params.light/100);sh.setUniform('uAtmosphere',APP.params.atmosphere/100);sh.setUniform('uColor',APP.params.color/100);sh.setUniform('uSourceColor',APP.params.sourceColor/100);
  sh.setUniform('uSeed',APP.recipe.seed);sh.setUniform('uH0',APP.recipe.h0);sh.setUniform('uH1',APP.recipe.h1);sh.setUniform('uH2',APP.recipe.h2);
  // 全エンジンは既存レシピの色と乱数を持つ。HALO/PRISMにも実際の光色として渡す。
  sh.setUniform('uR0',APP.recipe.r0);
  sh.setUniform('uC0',APP.recipe.c0);sh.setUniform('uC1',APP.recipe.c1);sh.setUniform('uC2',APP.recipe.c2);sh.setUniform('uC3',APP.recipe.c3);
  if(mode==='SMOKE'||mode==='VEIL'){
    sh.setUniform('uR1',APP.recipe.r1);sh.setUniform('uR2',APP.recipe.r2);
  }
}

function renderPreview(force=false){
  if(!APP.ready||!APP.source||APP.contextLost||(!force&&APP.busy))return;
  try{
    const sh=APP.shaders[APP.mode];
    shader(sh);setUniforms(sh,width,height);clear();plane(width,height,1,1);
  }catch(err){showError(err);}
  finally{if(!APP.contextLost)resetShader();}
}

// 保存/読み込み中にレシピや元画像を変更できないようにする。
function updateActionAvailability(){
  const locked=APP.busy||APP.contextLost;
  for(const id of ['openPhotoTop','openPhotoPrimary','revealButton','editToggle',
    'lightSlider','atmosphereSlider','colorSlider','sourceColorSlider','exportSize'])ui[id].disabled=locked;
  for(const button of ui.modeButtons)button.disabled=locked;
  ui.backButton.disabled=locked||!APP.history.length;
  ui.saveButton.disabled=locked||!APP.source;
}

function setBusy(on,label='REVEALING'){
  APP.busy=on;ui.renderOverlay.hidden=!on;ui.renderLabel.textContent=label;
  updateActionAvailability();
  if(!on&&APP.resizePending){APP.resizePending=false;windowResized();}
}

function clearError(){if(ui.errorPanel)ui.errorPanel.hidden=true;}

// 端末が対応しないサイズでは、空白のPNGを生成せず既存の小さいSIZEを案内する。
function validateExportSize(gl,w,h){
  if(gl.isContextLost())throw new Error('Graphics context lost. Reload Dream Catalogue to continue.');
  const viewport=gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const max=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  if(w>max||h>max||w>viewport[0]||h>viewport[1])throw new Error('This export size exceeds the device limit. Choose a smaller SIZE.');
}

function downloadBlob(blob,name){
  const objectURL=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=objectURL;a.download=name;
  try{document.body.appendChild(a);a.click();}
  finally{a.remove();setTimeout(()=>URL.revokeObjectURL(objectURL),30000);}
}

// iPadOSのデスクトップ表示にも対応する。タッチ対応Windowsは通常のPC保存のまま。
function isAppleMobile(){
  return /iPhone|iPad|iPod/i.test(navigator.userAgent||'')||
    (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
}

function photoShareFile(blob,name){
  if(typeof File!=='function'||typeof navigator.share!=='function'||typeof navigator.canShare!=='function')return null;
  try{
    const file=new File([blob],name,{type:'image/png'});
    return navigator.canShare({files:[file]})?file:null;
  }catch(err){return null;}
}

function clearPhotoSave(){
  const pending=pendingPhotoSave;pendingPhotoSave=null;
  ui.photoSavePreview.removeAttribute('src');
  // 長押しやダウンロードの処理中にURLを失効させない。
  if(pending)setTimeout(()=>URL.revokeObjectURL(pending.url),30000);
}

function closePhotoSave(){
  ui.photoSaveDialog.close();
  clearPhotoSave();
}

function showPhotoSave(blob,name,file){
  clearPhotoSave();
  const url=URL.createObjectURL(blob);
  pendingPhotoSave={blob,name,file,url};
  ui.photoSavePreview.src=url;
  ui.photoSaveButton.hidden=!file;
  ui.photoSaveButton.disabled=false;
  ui.photoSaveHint.textContent=file?
    'Choose Save Image in the system menu, or touch and hold the image.':
    'Touch and hold the image and choose Add to Photos, or download the PNG.';
  if(!ui.photoSaveDialog.open)ui.photoSaveDialog.showModal();
}

async function savePhotoFromDialog(){
  const pending=pendingPhotoSave;
  if(!pending?.file||ui.photoSaveButton.disabled)return;
  ui.photoSaveButton.disabled=true;
  try{
    // 新しいタップの有効時間内に、書き出し済みPNGを直接OSへ渡す。
    await navigator.share({files:[pending.file]});
    if(pendingPhotoSave===pending)closePhotoSave();
  }catch(err){
    if(pendingPhotoSave===pending&&err?.name!=='AbortError'){
      ui.photoSaveHint.textContent='Photos menu unavailable. Touch and hold the image, or download the PNG.';
    }
  }finally{if(pendingPhotoSave===pending)ui.photoSaveButton.disabled=false;}
}

function downloadPhotoFromDialog(){
  const pending=pendingPhotoSave;
  if(!pending)return;
  downloadBlob(pending.blob,pending.name);
  closePhotoSave();
}

async function deliverImage(blob,name){
  // PCではWeb Shareが使えても共有せず、ブラウザ標準のファイル保存へ。
  if(!isAppleMobile()){downloadBlob(blob,name);return;}
  const file=photoShareFile(blob,name);
  // iOSはWebアプリから写真ライブラリに直接書き込めない。
  // まだ操作の有効時間内ならOSの画像保存メニューを開く。
  if(file&&navigator.userActivation?.isActive){
    try{await navigator.share({files:[file]});return;}
    catch(err){if(err?.name==='AbortError')return;}
  }
  // 高解像度出力で操作の有効時間が切れても再レンダリングせず保存できる。
  showPhotoSave(blob,name,file);
}

async function saveHighRes(){
  if(!APP.source||APP.busy||APP.contextLost)return;
  clearError();
  setBusy(true,'RENDERING');
  let g;
  try{
    const longSide=Number(ui.exportSize.value)||2600;
    const ratio=APP.source.width/APP.source.height;
    let outW,outH;
    if(ratio>=1){outW=longSide;outH=Math.max(2,Math.round(longSide/ratio));}
    else{outH=longSide;outW=Math.max(2,Math.round(longSide*ratio));}
    validateExportSize(drawingContext,outW,outH);
    g=createGraphics(outW,outH,WEBGL);g.pixelDensity(1);g.noStroke();
    const gl=g.drawingContext;
    validateExportSize(gl,outW,outH);
    const sh=g.createShader(VERT,shaderSourceFor(APP.mode));
    g.shader(sh);setUniforms(sh,outW,outH,APP.mode);g.clear();g.plane(outW,outH,1,1);g.resetShader();
    await new Promise(r=>setTimeout(r,80));
    if(gl.isContextLost())throw new Error('Export graphics context lost. Choose a smaller SIZE.');
    const blob=await canvasToBlob(g.canvas,'image/png');
    if(gl.isContextLost())throw new Error('Export graphics context lost. Choose a smaller SIZE.');
    const base=(APP.sourceName||'dream-catalogue').replace(/\.[^.]+$/,'').replace(/[^a-z0-9_-]+/gi,'_');
    const name=`${base}_${APP.mode.toLowerCase()}_${Date.now()}.png`;
    // 保存UIを開く前に高解像度の一時キャンバスを解放する。
    g.remove();g=null;
    await deliverImage(blob,name);
  }catch(err){showError(err);}
  finally{
    try{if(g)g.remove();}catch(err){console.warn(err);}
    finally{setBusy(false);}
  }
}

function shaderSourceFor(mode){return mode==='HALO'?HALO_FRAG:mode==='VEIL'?VEIL_FRAG:mode==='SMOKE'?SMOKE_FRAG:PRISM_FRAG;}
function canvasToBlob(c,type){
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(new Error('Export timed out. Choose a smaller SIZE.')),45000);
    try{c.toBlob(b=>{clearTimeout(timeout);if(b&&b.size)resolve(b);else reject(new Error('Export failed.'));},type);}
    catch(err){clearTimeout(timeout);reject(err);}
  });
}
function showError(err){const msg=err&&err.message?err.message:String(err);console.error(msg);if(ui.errorDetail){ui.errorDetail.textContent=msg;ui.errorPanel.hidden=false;}else alert(msg);}
function windowResized(){
  if(!APP.ready||!APP.source||APP.contextLost)return;
  if(APP.busy){APP.resizePending=true;return;}
  fitPreviewCanvas(APP.source.width,APP.source.height);
  renderPreview();
}
