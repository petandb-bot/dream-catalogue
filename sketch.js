'use strict';

window.DC_SCRIPT_LOADED = true;

const APP = {
  version: '0.2.9',
  mode: 'HALO',
  params: { light: 60, atmosphere: 72, color: 82, sourceColor: 20 },
  recipe: null,
  history: [],
  source: null,
  optics: null,
  sourceName: '',
  shaders: {},
  renderer: null,
  ready: false,
  busy: false
};

const IDS = [
  'openPhotoTop','openPhotoPrimary','photoInput','canvasMount','emptyState','revealButton','backButton','editToggle','editChevron','editPanel','saveButton',
  'lightSlider','lightValue','atmosphereSlider','atmosphereValue','colorSlider','colorValue','sourceColorSlider','sourceColorValue','exportSize','renderOverlay','renderLabel','statusText','variationMeta','errorPanel','errorDetail'
];

const VERT = `
precision highp float;
attribute vec3 aPosition;
attribute vec2 aTexCoord;
uniform mat4 uModelViewProjectionMatrix;
varying vec2 vTexCoord;
void main(){vTexCoord=aTexCoord;gl_Position=uModelViewProjectionMatrix*vec4(aPosition,1.0);}`;

/* 共通の光学処理。形状は画像短辺を単位とし、光の積算・透過はリニアRGBで行う。
   フィルターの色調と光源由来の散乱を分離し、プレビューと書き出しで大きさを揃える。 */
const OPTICS_COMMON = `
precision highp float;
varying vec2 vTexCoord;
uniform sampler2D uTex;
uniform sampler2D uOptics;
uniform vec2 uOpticsSize;
uniform vec2 uResolution;
uniform float uLight;
uniform float uAtmosphere;
uniform float uColor;
uniform float uSourceColor;
uniform float uSeed;
uniform vec4 uH0;
uniform vec4 uH1;
uniform vec4 uH2;
uniform vec4 uR0;
uniform vec4 uR1;
uniform vec4 uR2;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;

float sat(float x){return clamp(x,0.0,1.0);}
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec2 imageScale(){return vec2(min(uResolution.x,uResolution.y))/uResolution;}
vec2 opticalPoint(vec2 uv){return (uv-.5)/imageScale();}
vec2 rot2(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c)*p;}
float hash21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float noise2(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);
}
float fbm4(vec2 p){
  float v=0.0,a=.52;mat2 m=mat2(1.56,1.11,-1.11,1.56);
  for(int i=0;i<4;i++){v+=a*noise2(p);p=m*p+13.71;a*=.48;}
  return v;
}
vec3 tex(vec2 uv){return texture2D(uTex,clamp(uv,0.0,1.0)).rgb;}
vec3 toLinear(vec3 c){
  c=clamp(c,0.0,1.0);return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
}
vec3 toSRGB(vec3 c){
  c=clamp(c,0.0,1.0);return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-.055,step(vec3(.0031308),c));
}
vec3 linTex(vec2 uv){return toLinear(tex(uv));}
float sourceKeep(){return smoothstep(0.0,1.0,uSourceColor);}
float opticalColor(){return uColor*(1.0-sourceKeep());}
float edgeFade(vec2 uv){
  vec2 p=min(uv,1.0-uv)/imageScale();
  return smoothstep(0.0,.055,min(p.x,p.y));
}
vec3 palette(float t){
  t=clamp(t,0.0,1.0);
  vec3 a=mix(uC0,uC1,smoothstep(0.0,.36,t));
  vec3 b=mix(uC2,uC3,smoothstep(.60,1.0,t));
  return mix(a,b,smoothstep(.32,.70,t));
}
vec3 lightTint(float t,float amount){
  vec3 p=toLinear(palette(t));p/=max(lum(p),.025);
  return mix(vec3(1.0),clamp(p,.38,2.1),sat(amount*opticalColor()));
}
// リニアRGBで事前にぼかした実画像の光マップを補間する。
// 4タイル: 近距離平均 / 近距離ハイライト / 広域平均 / 広域ハイライト。
// タイル境界の他のマップが線形フィルタで混入しないよう半画素内に収める。
struct LightField {vec3 average;vec3 highlight;};
vec3 mapSample(vec2 uv,vec2 tile){
  vec2 p=mix(vec2(.5),uOpticsSize-.5,clamp(uv,0.0,1.0))/uOpticsSize;
  return toLinear(texture2D(uOptics,(tile+p)*.5).rgb);
}
LightField lightField(vec2 uv,float r){
  float wide=smoothstep(.014,.085,r);
  LightField f;
  f.average=mix(mapSample(uv,vec2(0,0)),mapSample(uv,vec2(0,1)),wide);
  f.highlight=mix(mapSample(uv,vec2(1,0)),mapSample(uv,vec2(1,1)),wide);
  return f;
}
// 加算光の残りのハイライト余裕を滑らかに消費し、既存の白を暗くしない。
vec3 addLight(vec3 scene,vec3 energy){
  scene=clamp(scene,0.0,1.0);
  vec3 room=max(vec3(1.0)-scene,vec3(.0001));
  return scene+room*(vec3(1.0)-exp(-max(energy,vec3(0.0))/room));
}
vec3 subtleGrade(vec3 base,float warm){
  vec3 gain=mix(vec3(.91,.98,1.07),vec3(1.06,.98,.92),warm);
  vec3 graded=base*mix(vec3(1.0),gain,opticalColor()*.26);
  float yg=lum(graded),yb=lum(base);
  return clamp(graded*(yb/max(yg,.0001)),0.0,1.0);
}
vec3 finishImage(vec3 c,vec2 uv){
  vec3 display=toSRGB(c);
  // 粒子の大きさだけは出力画素単位の微細なディザとして扱う。
  float grain=hash21(floor(uv*uResolution)+uSeed*17.0)-.5;
  float amount=max(uLight,uAtmosphere)*.003;
  return clamp(display+grain*amount,0.0,1.0);
}
`;

const FILM_GRADE = `
vec3 hueRotateYIQ(vec3 c,float a){
  float Y=dot(c,vec3(.299,.587,.114));
  float I=dot(c,vec3(.596,-.274,-.322));
  float Q=dot(c,vec3(.211,-.523,.312));
  float cs=cos(a),sn=sin(a);
  float I2=I*cs-Q*sn;
  float Q2=I*sn+Q*cs;
  return vec3(Y+.956*I2+.621*Q2,Y-.272*I2-.647*Q2,Y-1.106*I2+1.703*Q2);
}
vec3 satAdjust(vec3 c,float amount){float y=lum(c);return mix(vec3(y),c,amount);}
vec3 filmResponse(vec3 base,float amount){
  vec3 c=clamp(base,0.0,1.0);
  float y=lum(c);
  float sh=1.0-smoothstep(.10,.58,y);
  float hi=smoothstep(.44,.96,y);
  float mid=sat(1.0-sh-hi);
  float wsum=max(sh+mid+hi,.001);

  float aSh=(uH0.x-.5)*2.05;
  float aMid=(uH1.y-.5)*2.55;
  float aHi=(uH2.w-.5)*1.85;
  vec3 shC=hueRotateYIQ(c,aSh);
  vec3 midC=hueRotateYIQ(c,aMid);
  vec3 hiC=hueRotateYIQ(c,aHi);
  vec3 x=(shC*sh+midC*mid+hiC*hi)/wsum;

  vec3 q;
  q.r=x.r*(.72+.34*uH0.w)+x.g*(.04+.22*uH1.x)+x.b*(.02+.18*uH2.z);
  q.g=x.g*(.72+.31*uH1.y)+x.b*(.04+.19*uH0.x)+x.r*(.02+.15*uH2.w);
  q.b=x.b*(.72+.34*uH2.x)+x.r*(.04+.23*uH1.z)+x.g*(.02+.17*uH0.z);

  float yq=max(lum(q),.001);
  float targetY=mix(y,yq,.16+.16*uH1.w);
  q*=targetY/yq;

  vec3 shGain=mix(vec3(.72,.91,1.28),vec3(1.24,.74,1.04),uH1.z);
  vec3 midGain=mix(vec3(.82,1.14,1.22),vec3(1.20,.92,.76),uH0.y);
  vec3 hiGain=mix(vec3(.72,.96,1.30),vec3(1.28,.80,1.03),uH2.y);
  q*=mix(vec3(1.0),shGain,sh*amount*.56);
  q*=mix(vec3(1.0),midGain,mid*amount*.46);
  q*=mix(vec3(1.0),hiGain,hi*amount*.62);

  float yy=max(lum(q),.001);
  float contrast=mix(.88,1.22,uH2.y);
  float y2=sat((yy-.5)*contrast+.5+(uH1.x-.5)*.08*amount);
  q*=max(y2,.008)/yy;
  float satAmt=mix(.74,1.62,uH2.z);
  q=satAdjust(q,mix(1.0,satAmt,amount));
  return mix(base,clamp(q,0.0,1.22),sat(amount));
}
vec3 sourceColorMix(vec3 base,vec3 graded){
  float keep=sat(uSourceColor);
  keep=keep*keep*(3.0-2.0*keep);
  float yg=max(lum(graded),.001);
  float yb=max(lum(base),.018);
  vec3 sourceTone=clamp(base*(yg/yb),0.0,1.28);
  vec3 procChroma=graded-vec3(yg);
  vec3 srcChroma=sourceTone-vec3(lum(sourceTone));
  vec3 mixed=vec3(yg)+mix(procChroma,srcChroma,keep);
  return clamp(mixed,0.0,1.24);
}
vec3 gradeFilm(vec3 base,float amount){
  if(amount<=0.0) return base;
  return clamp(sourceColorMix(base,filmResponse(base,amount)),0.0,1.0);
}

`;

// HALO: 元画像のハイライトを周囲へ拡散。独立したビームや光漏れは作らない。
const HALO_FRAG = OPTICS_COMMON + FILM_GRADE + `
void main(){
  vec2 uv=vTexCoord;
  vec3 base=tex(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  vec3 scene=toLinear(gradeFilm(base,sat(uColor*1.18)));
  float radius=mix(.026,.095,uAtmosphere)*mix(.75,1.3,uH0.x);
  LightField f=lightField(uv,radius);
  float glow=lum(f.highlight);
  float haze=uLight*uAtmosphere*smoothstep(.025,.45,glow)*.18;
  vec3 outc=mix(scene,f.average,haze);
  vec3 tint=lightTint(.20+.66*uH1.y,.40);
  outc=addLight(outc,f.highlight*tint*uLight*(.48+.94*uAtmosphere));
  gl_FragColor=vec4(finishImage(outc,uv),1.0);
}
`;

// SMOKE: 連続した濃度場と散乱。煙の柱、白い塗り、独立した光線を廃止。
const SMOKE_FRAG = OPTICS_COMMON + `
void main(){
  vec2 uv=vTexCoord;
  vec2 q=opticalPoint(uv);
  vec3 base=tex(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  vec2 p=rot2(q,(uH0.x-.5)*2.6);
  vec2 offset=vec2(uSeed*.071,uR1.x*11.0);
  p+=vec2((uH1.y-.5)*.80,(uH2.x-.5)*.80);
  vec2 flow=vec2(fbm4(p*1.35+offset),fbm4(p*1.35+offset+19.3))-.5;
  p+=flow*mix(.52,.98,uH0.y);
  float broad=fbm4(p*vec2(mix(1.05,1.75,uH0.z),mix(.85,1.65,uH1.x))+offset+4.5);
  float billow=fbm4(p*vec2(3.05,4.5)+offset+25.6);
  float detail=fbm4(p*vec2(7.0,9.5)+offset+53.1);
  float field=.62*broad+.28*billow+.10*detail;
  float threshold=mix(.24,.40,uR0.x);
  float density=smoothstep(threshold,threshold+.30,field);
  // 複数のスケールの濃淡を保持し、密度を白い不透明マスクへ飽和させない。
  density*=.68+.32*billow;
  float tau=uAtmosphere*(1.45*density+.42*density*density);
  float trans=exp(-tau);
  float scatterWeight=1.0-trans;

  LightField f=lightField(uv,mix(.035,.12,uAtmosphere));
  vec2 disp=flow*imageScale()*.004*uAtmosphere*density*edgeFade(uv);
  vec3 transmitted=toLinear(subtleGrade(tex(uv+disp),uR0.y));
  transmitted=mix(transmitted,f.average,scatterWeight*.14);

  // 局所的に暗い場所では煙も暗く、明るい場所だけ白く輝く。
  // 小さな環境光を残し、露光の少ない写真でも微かな煙の存在は保つ。
  float ambientY=.012+lum(f.average)*.82;
  vec3 ambient=mix(vec3(ambientY),f.average+vec3(.012),.33+.30*sourceKeep());
  vec3 tint=lightTint(.30+.50*uR1.y,.18);
  vec3 scatter=ambient*tint+f.highlight*tint*(.20+1.65*uLight);
  vec3 outc=transmitted*trans+clamp(scatter,0.0,1.0)*scatterWeight;
  outc=addLight(outc,f.highlight*tint*scatterWeight*uLight*.18);
  gl_FragColor=vec4(finishImage(outc,uv),1.0);
}
`;

// VEIL: 一枚の不均一な膜の厚さと勾配から、透過・屈折・干渉色を導出する。
const VEIL_FRAG = OPTICS_COMMON + `
float thickness(vec2 p,vec2 offset){
  float a=fbm4(p*vec2(1.10,2.0)+offset);
  float b=fbm4(p*vec2(3.1,4.6)+offset+22.7);
  return .72*a+.28*b;
}
vec3 interference(float phase,float amount){
  vec3 g=vec3(.5)+.5*cos(6.2831853*(phase+vec3(.00,.33,.67)));
  g/=max(lum(g),.12);
  return mix(vec3(1.0),clamp(g,.50,1.55),sat(amount));
}
void main(){
  vec2 uv=vTexCoord;
  vec2 q=opticalPoint(uv);
  vec3 base=tex(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  vec2 p=rot2(q,(uH0.x-.5)*3.0);
  vec2 off=vec2(uSeed*.067,uR1.x*13.0);
  vec2 warp=vec2(fbm4(p*1.12+off+8.0),fbm4(p*1.12+off+27.1))-.5;
  p+=warp*.70;
  float h=thickness(p,off);
  float cover=fbm4(p*.71+off+51.0);
  float m=smoothstep(.29,.62,cover*.65+h*.35);
  float membrane=m*uAtmosphere;
  // 同じ厚み関数の勾配で光を曲げる。円形レンズや虹色の線を別描画しない。
  const float eps=.007;
  vec2 grad=vec2(thickness(p+vec2(eps,0),off)-h,thickness(p+vec2(0,eps),off)-h)/eps;
  grad=rot2(grad,-(uH0.x-.5)*3.0);
  vec2 normal=grad/(1.0+length(grad));
  float slope=length(normal);
  vec2 disp=normal*imageScale()*membrane*mix(.022,.054,uH1.x)*edgeFade(uv);
  vec3 refracted=toLinear(subtleGrade(tex(uv+disp),uR0.y));

  LightField f=lightField(uv,mix(.022,.070,uAtmosphere));
  float illumination=smoothstep(.018,.44,lum(f.average+f.highlight*.6));
  float pearl=sat(slope*1.2)*membrane*illumination;
  float phase=h*1.75+uR2.y*.90;
  vec3 film=refracted*interference(phase,opticalColor()*membrane*(.14+.36*illumination)*(.45+.55*slope));
  film*=lum(refracted)/max(lum(film),.0001);
  film=clamp(film,0.0,1.0);
  vec3 outc=film;
  // 弱い曇りと反射も同じ膜・光源から生じるため、色のある輪郭を強制しない。
  float haze=membrane*(.09+.14*uLight);
  outc=mix(outc,f.average,haze);
  vec3 tint=lightTint(.20+.70*h,.26);
  outc=addLight(outc,(f.highlight*.80+f.average*.065)*tint*pearl*uLight*.65);
  gl_FragColor=vec4(finishImage(outc,uv),1.0);
}
`;

// PRISM: 元画像を屈折させる複数の光学領域。分光は屈折量に従属する。
const PRISM_FRAG = OPTICS_COMMON + FILM_GRADE + `
float zone(vec2 q,vec2 c,vec2 size,float a){
  vec2 v=rot2(q-c,a)/max(size,vec2(.01));return exp(-dot(v,v)*1.8);
}
void main(){
  vec2 uv=vTexCoord;
  vec2 q=opticalPoint(uv),sc=imageScale();
  vec3 base=tex(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  float a0=mix(-2.65,2.65,uH0.x),a1=a0+mix(.62,1.46,uH1.x),a2=a0-mix(.54,1.24,uH2.x);
  vec2 c0=(vec2(uH0.y,uH1.y)-.5)/sc;
  vec2 c1=(vec2(uH2.y,uH0.w)-.5)/sc;
  vec2 c2=(vec2(uH1.z,uH2.w)-.5)/sc;
  float z0=zone(q,c0,vec2(mix(.19,.39,uH0.z),mix(.11,.28,uH1.w)),a0);
  float z1=zone(q,c1,vec2(mix(.15,.34,uH1.x),mix(.10,.27,uH2.z)),a1);
  float z2=zone(q,c2,vec2(mix(.14,.31,uH2.x),mix(.09,.24,uH0.y)),a2);
  float coverage=1.0-exp(-(z0+z1+z2)*1.3);
  float strength=uAtmosphere*coverage;
  vec2 d0=vec2(cos(a0),sin(a0)),d1=vec2(cos(a1),sin(a1)),d2=vec2(cos(a2),sin(a2));
  vec2 direction=(d0*z0+d1*z1+d2*z2)/max(z0+z1+z2,.001);
  vec2 disp=direction*sc*strength*mix(.013,.096,uLight)*edgeFade(uv);
  vec2 dispersion=disp*opticalColor()*mix(.12,.47,uR0.x);
  vec3 raw=vec3(tex(uv+disp+dispersion).r,tex(uv+disp).g,tex(uv+disp-dispersion).b);
  vec3 film=toLinear(gradeFilm(raw,sat(uColor*1.12)));
  vec3 outc=film;
  LightField f=lightField(uv+disp,mix(.018,.060,uAtmosphere));
  float caustic=coverage*(1.0-coverage)*4.0;
  vec3 tint=lightTint(.20+.70*uH2.y,.40);
  outc=addLight(outc,f.highlight*tint*uLight*strength*(.16+.40*caustic));
  gl_FragColor=vec4(finishImage(outc,uv),1.0);
}
`;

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

function setup(){
  try{
    ui=bindUI();
    const c=createCanvas(960,720,WEBGL);
    APP.renderer=c;
    c.parent('canvasMount');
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
  ui.openPhotoTop.addEventListener('click',()=>ui.photoInput.click());
  ui.openPhotoPrimary.addEventListener('click',()=>ui.photoInput.click());
  ui.photoInput.addEventListener('change',handleFile);
  ui.modeButtons.forEach(btn=>btn.addEventListener('click',()=>setMode(btn.dataset.mode,true)));
  ui.revealButton.addEventListener('click',reveal);
  ui.backButton.addEventListener('click',goBack);
  ui.editToggle.addEventListener('click',toggleEdit);
  ui.saveButton.addEventListener('click',saveHighRes);
  bindSlider(ui.lightSlider,ui.lightValue,'light');
  bindSlider(ui.atmosphereSlider,ui.atmosphereValue,'atmosphere');
  bindSlider(ui.colorSlider,ui.colorValue,'color');
  bindSlider(ui.sourceColorSlider,ui.sourceColorValue,'sourceColor');
}

function bindSlider(input,output,key){
  input.addEventListener('input',()=>{APP.params[key]=Number(input.value);output.value=input.value;renderPreview();});
}

function syncControls(){
  for(const key of ['light','atmosphere','color','sourceColor']){
    ui[key+'Slider'].value=APP.params[key];
    ui[key+'Value'].value=APP.params[key];
  }
}

// 写真ごとに一度だけ光分布を計算する。全モード、REVEAL、保存で同じマップを使う。
const LIGHT_MAP_MAX=448;
const LIGHT_CHANNELS=6;
const SRGB_TO_LINEAR=Float32Array.from({length:256},(_,i)=>{
  const v=i/255;return v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);
});
function smooth01(v){v=Math.max(0,Math.min(1,v));return v*v*(3-2*v);}
function encodeLight(v){v=Math.max(0,Math.min(1,v));return Math.round(255*(v<=.0031308?v*12.92:1.055*Math.pow(v,1/2.4)-.055));}

// separable box blur x3 はガウス近似。累積和で半径によらず O(w*h)。
// RGB平均とハイライトRGBの6チャネルをまとめて処理する。
function blurLightAxis(src,dst,w,h,radius,horizontal){
  const length=horizontal?w:h;
  const lines=horizontal?h:w;
  const step=(horizontal?1:w)*LIGHT_CHANNELS;
  const lineStep=(horizontal?w:1)*LIGHT_CHANNELS;
  const last=length-1;
  const inv=1/(radius*2+1);
  for(let line=0;line<lines;line++){
    const base=line*lineStep;
    for(let c=0;c<LIGHT_CHANNELS;c++){
      let sum=0;
      for(let k=-radius;k<=radius;k++)sum+=src[base+Math.max(0,Math.min(last,k))*step+c];
      for(let x=0;x<length;x++){
        dst[base+x*step+c]=sum*inv;
        const left=Math.max(0,x-radius),right=Math.min(last,x+radius+1);
        sum+=src[base+right*step+c]-src[base+left*step+c];
      }
    }
  }
}

function blurLight(src,w,h,radius){
  const a=new Float32Array(src.length),b=new Float32Array(src.length);
  let input=src;
  for(let pass=0;pass<3;pass++){
    blurLightAxis(input,a,w,h,radius,true);
    blurLightAxis(a,b,w,h,radius,false);
    input=b;
  }
  return b;
}

function writeLightTile(pixels,w,h,data,wide,highlights){
  const stride=w*2*4,channel=highlights?3:0;
  for(let y=0;y<h;y++){
    let out=(y+(wide?h:0))*stride+(highlights?w*4:0);
    for(let x=0;x<w;x++){
      const i=(y*w+x)*LIGHT_CHANNELS+channel;
      pixels[out++]=encodeLight(data[i]);
      pixels[out++]=encodeLight(data[i+1]);
      pixels[out++]=encodeLight(data[i+2]);
      pixels[out++]=255; // 不透明にしてalpha premultiplicationによる色の変化を防ぐ
    }
  }
}

function buildOptics(img){
  const scale=Math.min(1,LIGHT_MAP_MAX/Math.max(img.width,img.height));
  const w=Math.max(2,Math.round(img.width*scale)),h=Math.max(2,Math.round(img.height*scale));
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx) throw new Error('Light map could not be created.');
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(img.canvas,0,0,w,h);
  const rgba=ctx.getImageData(0,0,w,h).data;
  const src=new Float32Array(w*h*LIGHT_CHANNELS);
  for(let i=0,j=0;i<rgba.length;i+=4,j+=LIGHT_CHANNELS){
    const r=SRGB_TO_LINEAR[rgba[i]],g=SRGB_TO_LINEAR[rgba[i+1]],b=SRGB_TO_LINEAR[rgba[i+2]];
    const y=r*.2126+g*.7152+b*.0722;
    const hi=smooth01((y-.075)/(.68-.075));
    src[j]=r;src[j+1]=g;src[j+2]=b;
    src[j+3]=r*hi;src[j+4]=g*hi;src[j+5]=b*hi;
  }
  const shortSide=Math.max(2,Math.min(w,h));
  const near=blurLight(src,w,h,Math.max(1,Math.round(shortSide*.013-.5)));
  const wide=blurLight(src,w,h,Math.max(1,Math.round(shortSide*.052-.5)));
  const atlas=createImage(w*2,h*2);
  atlas.loadPixels();
  writeLightTile(atlas.pixels,w,h,near,false,false);
  writeLightTile(atlas.pixels,w,h,near,false,true);
  writeLightTile(atlas.pixels,w,h,wide,true,false);
  writeLightTile(atlas.pixels,w,h,wide,true,true);
  atlas.updatePixels();
  // 元の写真と同じ上下方向のp5.Imageを使う。
  canvas.width=canvas.height=0;
  return {image:atlas,width:w,height:h};
}

// p5 1.11 RendererGL は元画像をキーにテクスチャを保持する。
// 写真を何度も開いたとき古い写真と光マップがGPUに残らないよう解放する。
function releaseImageTextures(images){
  const textures=APP.renderer?.textures;
  if(!textures||typeof textures.get!=='function') return;
  for(const image of images){
    if(!image) continue;
    const texture=textures.get(image);
    texture?.remove?.();
    textures.delete(image);
  }
}

function handleFile(e){
  const file=e.target.files&&e.target.files[0];
  if(!file) return;
  if(!file.type.startsWith('image/')){showError(new Error('Please choose an image file.'));return;}
  setBusy(true,'OPENING');
  const url=URL.createObjectURL(file);
  loadImage(url,img=>{
    URL.revokeObjectURL(url);
    try{
      const nextOptics=buildOptics(img);
      const oldImages=[APP.source,APP.optics?.image];
      APP.source=img;
      APP.optics=nextOptics;
      APP.sourceName=file.name||'photo';
      APP.history=[];
      APP.recipe=makeRecipe(APP.mode);
      fitPreviewCanvas(img.width,img.height);
      ui.emptyState.hidden=true;
      ui.errorPanel.hidden=true;
      ui.backButton.disabled=true;
      ui.statusText.textContent='READY / '+APP.mode;
      updateVariation();
      renderPreview();
      releaseImageTextures(oldImages);
    }catch(error){showError(error);}finally{setBusy(false);}
  },err=>{URL.revokeObjectURL(url);setBusy(false);showError(err||new Error('Image could not be opened.'));});
}

function fitPreviewCanvas(w,h){
  const maxDim=window.innerWidth<821?1180:1500;
  const s=Math.min(1,maxDim/Math.max(w,h));
  resizeCanvas(Math.max(2,Math.round(w*s)),Math.max(2,Math.round(h*s)));
}

function setMode(mode,push=true){
  if(!APP.shaders[mode]) return;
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
  if(!APP.history.length) return;
  const prev=APP.history.pop();
  APP.mode=prev.mode;APP.params={...prev.params};APP.recipe=prev.recipe;
  syncControls();
  document.documentElement.dataset.mode=APP.mode.toLowerCase();
  ui.modeButtons.forEach(b=>{const on=b.dataset.mode===APP.mode;b.classList.toggle('active',on);b.setAttribute('aria-pressed',on?'true':'false');});
  ui.backButton.disabled=APP.history.length===0;
  updateVariation();
  renderPreview();
}

function toggleEdit(){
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
function pulseButton(){ui.revealButton.animate([{transform:'translateX(0)'},{transform:'translateX(5px)'},{transform:'translateX(0)'}],{duration:180,easing:'ease-out'});}

function setUniforms(sh,w,h){
  const values={
    uTex:APP.source,uOptics:APP.optics.image,uOpticsSize:[APP.optics.width,APP.optics.height],
    uResolution:[w,h],uLight:APP.params.light/100,uAtmosphere:APP.params.atmosphere/100,
    uColor:APP.params.color/100,uSourceColor:APP.params.sourceColor/100,uSeed:APP.recipe.seed,
    uH0:APP.recipe.h0,uH1:APP.recipe.h1,uH2:APP.recipe.h2,uR0:APP.recipe.r0,uR1:APP.recipe.r1,uR2:APP.recipe.r2,
    uC0:APP.recipe.c0,uC1:APP.recipe.c1,uC2:APP.recipe.c2,uC3:APP.recipe.c3
  };
  // p5.setUniform はシェーダーコンパイラが省略したuniformを無視する。
  for(const [name,value] of Object.entries(values)) sh.setUniform(name,value);
}

function renderPreview(){
  if(!APP.ready||!APP.source||!APP.optics) return;
  try{
    const sh=APP.shaders[APP.mode];
    shader(sh);setUniforms(sh,width,height);clear();plane(width,height,1,1);resetShader();
  }catch(err){showError(err);}
}

function setBusy(on,label='REVEALING'){
  APP.busy=on;ui.renderOverlay.hidden=!on;ui.renderLabel.textContent=label;ui.saveButton.disabled=on||!APP.source;
}

async function saveHighRes(){
  if(!APP.source||!APP.optics||APP.busy) return;
  setBusy(true,'RENDERING');
  let g;
  try{
    const longSide=Number(ui.exportSize.value)||2600;
    const ratio=APP.source.width/APP.source.height;
    let outW,outH;
    if(ratio>=1){outW=longSide;outH=Math.max(2,Math.round(longSide/ratio));}
    else{outH=longSide;outW=Math.max(2,Math.round(longSide*ratio));}
    g=createGraphics(outW,outH,WEBGL);g.pixelDensity(1);g.noStroke();
    const sh=g.createShader(VERT,shaderSourceFor(APP.mode));
    g.shader(sh);setUniforms(sh,outW,outH);g.clear();g.plane(outW,outH,1,1);g.resetShader();
    await new Promise(r=>setTimeout(r,80));
    const blob=await canvasToBlob(g.canvas,'image/png');
    const base=(APP.sourceName||'dream-catalogue').replace(/\.[^.]+$/,'').replace(/[^a-z0-9_-]+/gi,'_');
    const file=new File([blob],`${base}_${APP.mode.toLowerCase()}_${Date.now()}.png`,{type:'image/png'});
    if(navigator.canShare&&navigator.canShare({files:[file]})) await navigator.share({files:[file],title:'Dream Catalogue'});
    else{const a=document.createElement('a');const objectURL=URL.createObjectURL(blob);a.href=objectURL;a.download=file.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(objectURL),1200);}
  }catch(err){showError(err);}finally{if(g)g.remove();setBusy(false);}
}

function shaderSourceFor(mode){return mode==='HALO'?HALO_FRAG:mode==='VEIL'?VEIL_FRAG:mode==='SMOKE'?SMOKE_FRAG:PRISM_FRAG;}
function canvasToBlob(c,type){return new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(new Error('Export failed.')),type));}
function showError(err){const msg=err&&err.message?err.message:String(err);console.error(msg);if(ui.errorDetail){ui.errorDetail.textContent=msg;ui.errorPanel.hidden=false;}else alert(msg);}
function windowResized(){if(APP.source&&window.innerWidth<821) fitPreviewCanvas(APP.source.width,APP.source.height);renderPreview();}
