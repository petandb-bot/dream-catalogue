'use strict';

window.DC_SCRIPT_LOADED = true;

const APP = {
  version: '0.2.11',
  mode: 'HALO',
  params: { light: 70, atmosphere: 82, color: 90, sourceColor: 18 },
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

/* 共通部分は入出力、光マップの読み出し、色・ノイズの基礎演算のみ。
   各エンジンが固有の光の表現を持ち、元写真の座標はどのモードでも固定。 */
const SHADER_COMMON = `
precision highp float;
varying vec2 vTexCoord;
uniform sampler2D uTex;
uniform sampler2D uOptics;
uniform vec2 uOpticsSize;
uniform vec3 uSceneLight;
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
uniform vec4 uShade0; // intensity, direction, projected center x and y
uniform vec4 uShade1; // profile, width, softness, reach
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
// 元画像は必ず現在の画素だけを読み出す。変形可能なのは光マップのみ。
vec3 sourcePixel(){return texture2D(uTex,clamp(vTexCoord,0.0,1.0)).rgb;}
vec3 toLinear(vec3 c){
  c=clamp(c,0.0,1.0);return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
}
vec3 toSRGB(vec3 c){
  c=clamp(c,0.0,1.0);return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-.055,step(vec3(.0031308),c));
}
float sourceKeep(){return smoothstep(0.0,1.0,uSourceColor);}
float opticalColor(){return uColor*(1.0-sourceKeep());}
vec3 palette(float t){
  t=clamp(t,0.0,1.0);
  vec3 a=mix(uC0,uC1,smoothstep(0.0,.36,t));
  vec3 b=mix(uC2,uC3,smoothstep(.60,1.0,t));
  return mix(a,b,smoothstep(.32,.70,t));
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
vec3 screenLight(vec3 base,vec3 light){
  return vec3(1.0)-(vec3(1.0)-clamp(base,0.0,1.0))*(vec3(1.0)-clamp(light,0.0,1.0));
}
vec3 colorLight(vec3 rgb,float amount){
  return mix(vec3(1.0),clamp(rgb,0.0,1.0),sat(amount*opticalColor()));
}
float lightLevel(vec3 linearLight){return sqrt(max(lum(linearLight),0.0));}
float ellipseField(vec2 p,vec2 c,vec2 size,float angle){
  vec2 q=rot2(p-c,angle)/max(size,vec2(.01));return exp(-dot(q,q)*1.65);
}
// 減光は黒い塗りではなく、受け取る露光の減少として計算する。
// 既存の暗部を潰さないようにし、残留光の色も低い彩度に制限する。
vec3 shadowExposure(vec3 scene,float stops,vec3 residual){
  vec3 linear=toLinear(scene);
  float receiving=mix(.38,1.0,smoothstep(.008,.35,lum(linear)));
  vec3 absorption=mix(vec3(1.0),vec3(.84)+.30*(vec3(1.0)-residual),opticalColor()*.72);
  return toSRGB(linear*exp2(-max(stops,0.0)*receiving*absorption));
}
vec3 finishDisplay(vec3 display,vec2 uv,float grainStrength){
  float grain=hash21(floor(uv*uResolution)+uSeed*17.0)-.5;
  return clamp(display+grain*max(uLight,uAtmosphere)*grainStrength,0.0,1.0);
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

// HALO — フィルム感光層のにじみと、画面端に残った柔らかい感光。
// 光源を抽出して広げるだけで、写真自体の座標は一切動かさない。
const HALO_FRAG = SHADER_COMMON + FILM_GRADE + `
// 画面外の物体をぼかして投影した半影。直線や輪郭を描くのではなく、光の通過率を返す。
float haloPenumbra(vec2 uv){
  vec2 center=mix(vec2(.20),vec2(.80),uShade0.zw);
  vec2 p=rot2((uv-center)/imageScale(),uShade0.y*6.2831853);
  float bend=(noise2(vec2(p.y*.95,uSeed*.081+5.4))-.5)*.18;
  float softness=mix(.060,.20,uShade1.z)*(.76+.38*smoothstep(-.5,.7,p.y));
  float edge=smoothstep(-softness,softness,p.x+bend);
  float width=mix(.16,.43,uShade1.y);
  float passing=1.0-smoothstep(width-softness*.55,width+softness,abs(p.x+bend));
  float span=p.y/mix(.62,1.25,uShade1.w);
  passing*=exp(-span*span*.60);
  return mix(edge,passing,step(.50,uShade1.x));
}
void main(){
  vec2 uv=vTexCoord,p=opticalPoint(uv);
  vec3 base=sourcePixel();
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  vec3 scene=gradeFilm(base,sat(uColor*1.18));
  vec3 near=mapSample(uv,vec2(1,0));
  vec3 wide=mapSample(uv,vec2(1,1));
  float core=lightLevel(near);
  float spread=lightLevel(wide);
  float halo=(core*.32+spread*(.24+.40*uAtmosphere))*uLight;
  vec3 cool=mix(vec3(.56,.80,1.0),vec3(.72,.62,1.0),uH2.x);
  vec3 warm=mix(vec3(1.0,.70,.82),vec3(1.0,.84,.54),uH1.y);
  vec3 tint=colorLight(mix(cool,warm,uH0.w),.95);
  float blocked=0.0;
  if(uShade0.x>0.0&&uLight>0.0&&uAtmosphere>0.0){
    blocked=uShade0.x*uLight*uAtmosphere*haloPenumbra(uv);
    float receiving=.36+.64*smoothstep(.01,.32,lum(wide)+lum(uSceneLight)*.55);
    scene=shadowExposure(scene,blocked*1.62*receiving,mix(cool,warm,.36));
  }
  vec3 outc=screenLight(scene,tint*halo*(1.0-blocked*.94));
  // 大きな感光の斑は輪郭がなく、ハイライトとは異なる穏やかな色の余韻。
  float side=step(.5,uH2.z);
  vec2 c=(vec2(mix(-.22,1.22,side),mix(.05,.95,uH0.x))-.5)/imageScale();
  float leak=ellipseField(p,c,vec2(mix(.60,1.0,uH1.x),mix(.38,.76,uH2.y)),(uH1.z-.5)*1.8);
  float n=fbm4(p*.90+vec2(uSeed*.031,14.7));
  float anchor=.10+.90*smoothstep(.012,.22,lum(uSceneLight));
  vec3 leakTint=colorLight(mix(vec3(.53,.76,1.0),vec3(1.0,.52,.77),uH1.z),.92);
  outc=screenLight(outc,leakTint*leak*(.42+.58*n)*uLight*uAtmosphere*anchor*.25*(1.0-blocked));
  gl_FragColor=vec4(finishDisplay(outc,uv,.005),1.0);
}
`;

// SMOKE — 不均質な蒸気の層。独立した煙の柱ではなく、ゆるやかに重なる雲と細かな濃淡。
// 透過率の変化と空気中の散乱で見せる。被写体の歪み・ぼかした二重像は使用しない。
const SMOKE_FRAG = SHADER_COMMON + `
void main(){
  vec2 uv=vTexCoord,q=opticalPoint(uv);
  vec3 base=sourcePixel();
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  vec2 p=rot2(q,(uH0.x-.5)*3.4);
  vec2 off=vec2(uSeed*.071,uR1.x*13.0);
  vec2 warp=vec2(fbm4(p*1.25+off),fbm4(p*1.25+off+19.7))-.5;
  p+=warp*mix(.70,1.30,uH0.y);
  p+=vec2((uH1.y-.5)*.80,(uH2.x-.5)*.65);
  float macro=fbm4(p*vec2(1.20,1.95)+off+4.5);
  float billow=fbm4(p*vec2(2.80,5.4)+off+25.6);
  float fine=fbm4(p*vec2(7.5,11.0)+off+53.1);
  float drift=(fbm4(vec2(p.x*1.14,uR0.y*7.0)+off)-.5)*.60;
  float cloud=exp(-pow((p.y-drift-(uR0.z-.5)*.45)/mix(.32,.75,uH1.w),2.0)*1.20);
  float field=.60*macro+.27*billow+.13*fine;
  float threshold=mix(.24,.36,uR0.x);
  float density=smoothstep(threshold,threshold+.27,field)*(.30+.70*cloud);
  density*=.62+.38*billow;
  float tau=uAtmosphere*density*mix(1.40,2.45,uR1.z);
  float trans=exp(-tau),s=1.0-trans;
  LightField f=lightField(uv,.065+.035*uAtmosphere);
  vec3 neutral=mix(vec3(.91,.96,1.0),vec3(1.0,.96,.89),uR0.y);
  vec3 vaporTint=colorLight(mix(neutral,palette(.48+.42*uR1.y),.26),.72);
  vec3 ambient=vec3(.018+lum(uSceneLight)*.50+lum(f.average)*.33);
  float blocked=0.0;
  if(uShade0.x>0.0&&uLight>0.0&&uAtmosphere>0.0){
    // 同じ蒸気の密度場を仮想の照明方向へ辿る。濃い蒸気の向こうにある薄い層は暗くなる。
    vec2 direction=vec2(cos(uShade0.y*6.2831853),sin(uShade0.y*6.2831853));
    vec2 upstream=p+direction*mix(.12,.40,uShade1.w);
    float ahead=fbm4(upstream*vec2(1.20,1.95)+off+4.5);
    float interior=fbm4((upstream+vec2(.08,-.04))*vec2(2.80,5.4)+off+25.6);
    float depth=mix(ahead,interior,.34);
    float sheltered=smoothstep(.29,.63,depth);
    float pocket=smoothstep(.20,.65,density)*(.45+.55*sheltered);
    float cloudShade=mix(sheltered,pocket,.30+.45*uShade1.x);
    blocked=uShade0.x*uLight*uAtmosphere*cloudShade*(.42+.58*sqrt(density));
  }
  vec3 scatter=ambient*vaporTint*(.70+.45*uLight)*(1.0-blocked*.73)+f.highlight*vaporTint*(.40+1.12*uLight)*(1.0-blocked);
  vec3 src=toLinear(base);
  vec3 outc=src*trans*(1.0-blocked*.32)+clamp(scatter,0.0,1.0)*s;
  // 薄い散乱光は実画像のハイライトのみに反応する。
  outc=addLight(outc,f.highlight*vaporTint*s*uLight*.22*(1.0-blocked));
  gl_FragColor=vec4(finishDisplay(toSRGB(outc),uv,.004),1.0);
}
`;

// VEIL — 透明な膜を照らしたときの淡い乳光、色の干渉、柔らかな色の境界。
// 形状場は色と光量のためだけに使用し、元写真を屈折・移動しない。
const VEIL_FRAG = SHADER_COMMON + `
// 膜の後ろにある不明瞭な影。柔らかな折れ方を持つ一枚の透過層で、幾何記号にはしない。
float veilShadow(vec2 uv,float thickness){
  vec2 center=mix(vec2(.18),vec2(.82),uShade0.zw);
  vec2 p=rot2((uv-center)/imageScale(),6.2831853*uShade0.y);
  float bend=(fbm4(vec2(p.y*.86,uSeed*.084+11.0))-.5)*.32;
  float width=mix(.16,.43,uShade1.y);
  float soft=mix(.10,.26,uShade1.z);
  float fold=1.0-smoothstep(width*.35,width+soft,abs(p.x+bend));
  float span=p.y/mix(.54,1.18,uShade1.w);
  fold*=exp(-span*span*.58);
  float curtain=smoothstep(-soft,soft,p.x+bend);
  return mix(fold,curtain,step(.66,uShade1.x))*(.50+.50*smoothstep(.27,.70,thickness));
}
vec3 pearlColor(float thickness,float seed){
  vec3 spectrum=.56+.44*cos(6.2831853*(thickness+vec3(.00,.33,.67)));
  float paletteWeight=(.55-.20*seed)*smoothstep(0.0,.15,thickness)*(1.0-smoothstep(.85,1.0,thickness));
  return mix(spectrum,palette(thickness),paletteWeight);
}
void main(){
  vec2 uv=vTexCoord,q=opticalPoint(uv);
  vec3 base=sourcePixel();
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  vec2 p=rot2(q,(uH0.x-.5)*2.9);
  vec2 off=vec2(uSeed*.062,uR1.x*12.0);
  vec2 warp=vec2(fbm4(p*.88+off+3.1),fbm4(p*.91+off+22.4))-.5;
  p+=warp*.72;
  float broad=fbm4(p*vec2(.66,1.15)+off+7.8);
  float middle=fbm4(p*vec2(1.65,2.85)+off+31.0);
  float thickness=sat(broad*.69+middle*.31);
  float membrane=smoothstep(.23,.67,thickness)*uAtmosphere;
  // 一枚の膜に含まれる二つの穏やかな厚さ領域。周期的な線や円弧は描かない。
  float t=fract(.50+(thickness-.50)*1.74+p.x*.27+uR2.y);
  vec3 pearl=pearlColor(t,uR2.x);
  float luma=lum(base);
  vec3 gain=colorLight(mix(vec3(.40),pearl,.90),.93);
  gain/=max(lum(gain),.10);
  vec3 toned=base*gain;
  toned*=luma/max(lum(toned),.0001);
  vec3 scene=mix(base,clamp(toned,0.0,1.0),membrane*(.38+.48*uColor));
  // 淡い乳光は光を取り込んだ膜から生まれる。広い色の層は被写体を覆わず透過させる。
  LightField f=lightField(uv,.05+.04*uAtmosphere);
  float illumination=lightLevel(f.highlight);
  float ambient=.021+.17*lightLevel(uSceneLight)+.11*lightLevel(f.average);
  float milky=membrane*(ambient+.56*illumination*uLight)*(.55+.28*uLight);
  float blocked=0.0;
  if(uShade0.x>0.0&&uLight>0.0&&membrane>0.0){
    blocked=uShade0.x*uLight*membrane*veilShadow(uv,thickness);
    // 透過する波長がわずかに異なる影。ただし元写真の座標や陰影の細部は維持する。
    vec3 residual=mix(vec3(.92),pearlColor(fract(t+.38),uR2.x),.55);
    scene=shadowExposure(scene,blocked*1.46,residual);
  }
  vec3 tint=colorLight(mix(vec3(.97,.98,1.0),pearl,.90),.94);
  vec3 outc=screenLight(scene,tint*milky*(1.0-blocked*.88));
  float softArea=ellipseField(p,vec2((uR0.w-.5)*.66,(uR1.w-.5)*.60),vec2(.52,.72),uR0.y*1.6);
  vec3 secondary=colorLight(pearlColor(fract(t+.20),uR1.z),.95);
  outc=screenLight(outc,secondary*softArea*membrane*(.065+.20*illumination)*uLight*(1.0-blocked*.90));
  gl_FragColor=vec4(finishDisplay(outc,uv,.003),1.0);
}
`;

// PRISM — 写真のハイライトを光として取り出し、拡散したスペクトルの層に変換する。
// 移動・色分離する対象は光マップのみ。被写体の輪郭は固定する。
const PRISM_FRAG = SHADER_COMMON + FILM_GRADE + `
// 波長ごとに異なる経路で仮想の遮光面を通る。暗い虹を描くのではなく各光束を減衰させる。
float prismStop(vec2 opticalPos){
  vec2 center=(mix(vec2(.18),vec2(.82),uShade0.zw)-.5)/imageScale();
  vec2 p=rot2(opticalPos-center,6.2831853*uShade0.y);
  float bend=(noise2(vec2(p.y*1.10,uSeed*.072+7.1))-.5)*.19;
  float soft=mix(.075,.22,uShade1.z);
  float width=mix(.12,.39,uShade1.y);
  float edge=smoothstep(-soft,soft,p.x+bend);
  float slot=1.0-smoothstep(width*.47,width+soft,abs(p.x+bend));
  float span=p.y/mix(.65,1.15,uShade1.w);
  slot*=exp(-span*span*.45);
  return mix(edge,slot,step(.48,uShade1.x));
}
vec3 spectral(float t){
  float phase=fract(t);
  float w=.38*smoothstep(0.0,.15,phase)*(1.0-smoothstep(.85,1.0,phase));
  return mix(.56+.44*cos(6.2831853*(phase+vec3(.00,.67,.33))),palette(phase),w);
}
void main(){
  vec2 uv=vTexCoord,q=opticalPoint(uv),sc=imageScale();
  vec3 base=sourcePixel();
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  vec3 scene=gradeFilm(base,sat(uColor*.68));
  float a0=mix(-2.65,2.65,uH0.x),a1=a0+mix(.62,1.46,uH1.x),a2=a0-mix(.54,1.24,uH2.x);
  vec2 d0=vec2(cos(a0),sin(a0)),d1=vec2(cos(a1),sin(a1)),d2=vec2(cos(a2),sin(a2));
  vec2 c0=(vec2(uH0.y,uH1.y)-.5)/sc;
  vec2 c1=(vec2(uH2.y,uH0.w)-.5)/sc;
  vec2 c2=(vec2(uH1.z,uH2.w)-.5)/sc;
  float z0=ellipseField(q,c0,vec2(mix(.22,.46,uH0.z),mix(.16,.34,uH1.w)),a0);
  float z1=ellipseField(q,c1,vec2(mix(.20,.39,uH1.x),mix(.15,.32,uH2.z)),a1);
  float z2=ellipseField(q,c2,vec2(mix(.18,.34,uH2.x),mix(.13,.27,uH0.y)),a2);
  float shift=mix(.032,.155,uLight)*(.52+.48*uAtmosphere);
  float n=fbm4(q*1.28+vec2(uSeed*.033,18.4));
  // 既にぼかしたハイライトだけを光学領域に分配する。
  float g0=lightLevel(mapSample(uv+d0*sc*shift,vec2(1,1)));
  float g1=lightLevel(mapSample(uv-d1*sc*shift*.75,vec2(1,1)));
  float g2=lightLevel(mapSample(uv+d2*sc*shift*.62,vec2(1,1)));
  vec3 t0=colorLight(spectral(.08+uH0.w+n*.46),.98);
  vec3 t1=colorLight(spectral(.43+uH1.y+n*.37),.98);
  vec3 t2=colorLight(spectral(.77+uH2.w+n*.40),.98);
  float amount=uLight*uAtmosphere;
  float shadeStrength=uShade0.x*amount;
  float b0=0.0,b1=0.0,b2=0.0,localBlock=0.0;
  if(shadeStrength>0.0){
    b0=shadeStrength*prismStop(q+d0*shift);
    b1=shadeStrength*prismStop(q-d1*shift*.75);
    b2=shadeStrength*prismStop(q+d2*shift*.62);
    localBlock=shadeStrength*prismStop(q);
    float receiving=.28+.72*smoothstep(.015,.40,lum(uSceneLight)*.40+max(g0,max(g1,g2))*.55);
    scene=shadowExposure(scene,localBlock*.93*receiving,spectral(.68+uShade1.x*.33));
  }
  vec3 outc=screenLight(scene,t0*z0*g0*(1.0-b0)*amount*.90+t1*z1*g1*(1.0-b1)*amount*.78+t2*z2*g2*(1.0-b2)*amount*.72);
  // 一つの方向に分光した広域光を加える。色の分離は光マップ内だけで生じ、
  // 元画像に複製や色ずれの輪郭は作らない。
  float redGlow=lightLevel(mapSample(uv-d0*sc*shift*1.45,vec2(1,1)));
  float cyanGlow=lightLevel(mapSample(uv+d0*sc*shift*.72,vec2(1,1)));
  vec3 redTint=colorLight(spectral(.13+n*.19),1.0);
  vec3 cyanTint=colorLight(spectral(.61+n*.19),1.0);
  float redBlock=0.0,cyanBlock=0.0;
  if(shadeStrength>0.0){
    redBlock=shadeStrength*prismStop(q-d0*shift*1.45);
    cyanBlock=shadeStrength*prismStop(q+d0*shift*.72);
  }
  outc=screenLight(outc,(redTint*redGlow*.30*(1.0-redBlock)+cyanTint*cyanGlow*.27*(1.0-cyanBlock))*amount*(.36+.64*sat(z0+z1+z2)));
  // 透過する色の薄い広がり、光源のない場所でも控えめな色調を残す。
  float field=sat(z0*.55+z1*.42+z2*.36);
  float phase=.15+dot(q,d0)*.50+n*.36+uR1.y*.55;
  float available=.05+.95*smoothstep(.018,.28,lum(uSceneLight));
  vec3 wash=colorLight(spectral(phase),.85);
  outc=screenLight(outc,wash*field*amount*(.05+.15*available)*(1.0-localBlock));
  float bloom=lightLevel(mapSample(uv,vec2(1,0)));
  outc=screenLight(outc,colorLight(spectral(.25+n*.45),.68)*bloom*uLight*(.15+.13*uAtmosphere)*(1.0-localBlock*.88));
  gl_FragColor=vec4(finishDisplay(outc,uv,.004),1.0);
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
  const mean=[0,0,0];
  for(let i=0,j=0;i<rgba.length;i+=4,j+=LIGHT_CHANNELS){
    const r=SRGB_TO_LINEAR[rgba[i]],g=SRGB_TO_LINEAR[rgba[i+1]],b=SRGB_TO_LINEAR[rgba[i+2]];
    const y=r*.2126+g*.7152+b*.0722;
    const hi=smooth01((y-.075)/(.68-.075));
    src[j]=r;src[j+1]=g;src[j+2]=b;
    mean[0]+=r;mean[1]+=g;mean[2]+=b;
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
  return {image:atlas,width:w,height:h,sceneLight:mean.map(v=>v/(w*h))};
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

// 既存のレシピを崩さず、REVEALの一部だけに投影・自己遮蔽・透過の影を追加する。
function makeShadowRecipe(rnd){
  const choice=rnd();
  const intensity=choice<.38?0:choice<.80?.28+rnd()*.36:.66+rnd()*.30;
  return {
    shade0:[intensity,rnd(),rnd(),rnd()],
    shade1:[rnd(),rnd(),rnd(),rnd()]
  };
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
  return {seed,h0,h1,h2,r0:[rnd(),rnd(),rnd(),rnd()],r1:[rnd(),rnd(),rnd(),rnd()],r2:[rnd(),rnd(),rnd(),rnd()],c0:s.c0,c1:s.c1,c2:s.c2,c3:s.c3,spectrum:s.name,id:Math.floor(rnd()*count)+1,...makeShadowRecipe(rnd)};
}

function updateVariation(){if(ui.variationMeta) ui.variationMeta.textContent='CATALOGUE / '+APP.mode+' / '+String(APP.recipe?.id||1).padStart(2,'0')+' / '+(APP.recipe?.spectrum||'—');}
function pulseButton(){ui.revealButton.animate([{transform:'translateX(0)'},{transform:'translateX(5px)'},{transform:'translateX(0)'}],{duration:180,easing:'ease-out'});}

function setUniforms(sh,w,h){
  const values={
    uTex:APP.source,uOptics:APP.optics.image,uOpticsSize:[APP.optics.width,APP.optics.height],uSceneLight:APP.optics.sceneLight,
    uResolution:[w,h],uLight:APP.params.light/100,uAtmosphere:APP.params.atmosphere/100,
    uColor:APP.params.color/100,uSourceColor:APP.params.sourceColor/100,uSeed:APP.recipe.seed,
    uH0:APP.recipe.h0,uH1:APP.recipe.h1,uH2:APP.recipe.h2,uR0:APP.recipe.r0,uR1:APP.recipe.r1,uR2:APP.recipe.r2,
    uShade0:APP.recipe.shade0||[0,0,0,0],uShade1:APP.recipe.shade1||[0,0,0,0],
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
