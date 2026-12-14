'use strict';

window.DC_SCRIPT_LOADED = true;

const APP = {
  version: '0.2.8.8',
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

// EDITの標準値までは従来の描画を維持し、上限に向かって追加の強度を与える。
const EDIT_HEADROOM = `
float editBoost(float v,float standard){
  return .64*pow(clamp((v-standard)/(1.0-standard),0.0,1.0),1.35);
}
vec3 boostScreenEnergy(vec3 energy,float extra){
  if(extra<=0.0)return energy;
  // Screen合成の上限に近い光は柔らかく飽和させ、白飛びや反転を増やさない。
  return energy+max(vec3(1.0)-energy,vec3(0.0))*(vec3(1.0)-exp(-max(energy,vec3(0.0))*extra));
}
vec3 boostLightTint(vec3 tint,float extra){
  if(extra<=0.0)return tint;
  float y=lum(tint);
  return clamp(vec3(y)+(tint-vec3(y))*(1.0+extra),0.0,1.0);
}
`;

const HALO_COMMON = `
precision highp float;
varying vec2 vTexCoord;
uniform sampler2D uTex;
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
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;

float sat(float x){return clamp(x,0.0,1.0);} 
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec2 mirrorUV(vec2 uv){vec2 q=mod(uv,2.0);return 1.0-abs(q-1.0);} 
vec3 tex(vec2 uv){return texture2D(uTex,clamp(uv,0.0,1.0)).rgb;}
vec3 texM(vec2 uv){return texture2D(uTex,mirrorUV(uv)).rgb;}
float hash21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);} 
float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.0-15.0)+10.0);float a=hash21(i),b=hash21(i+vec2(1,0)),c=hash21(i+vec2(0,1)),d=hash21(i+vec2(1,1));return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);} 
float fbm(vec2 p){float v=0.0,a=.5;mat2 m=mat2(1.53,1.17,-1.17,1.53);for(int i=0;i<6;i++){v+=a*noise2(p);p=m*p+17.13;a*=.5;}return v;}
float ridge(float x){return 1.0-abs(2.0*x-1.0);}
float edge(vec2 uv,float px){vec2 dx=vec2(px,0),dy=vec2(0,px);float ex=abs(lum(texM(uv+dx))-lum(texM(uv-dx)));float ey=abs(lum(texM(uv+dy))-lum(texM(uv-dy)));return sat((ex+ey)*2.15);} 
float bright(vec2 uv,float t){float y=lum(texM(uv));return smoothstep(t-.055,t+.075,y)*sat((y-t+.08)/(1.08-t));}
float ringBright(vec2 uv,float r,float t){vec2 px=vec2(1.0)/uResolution;vec2 x=vec2(r*px.x,0),y=vec2(0,r*px.y);float s=0.0;s+=bright(uv+x,t);s+=bright(uv-x,t);s+=bright(uv+y,t);s+=bright(uv-y,t);s+=bright(uv+x+y,t);s+=bright(uv+x-y,t);s+=bright(uv-x+y,t);s+=bright(uv-x-y,t);return s*.125;}

// 抽出された光量を滑らかにつなぐ。色や被写体の複製ではなく光だけを混ぜる。
float softHighlight(vec2 uv,float radius,float threshold){
  vec2 r=radius*min(uResolution.x,uResolution.y)/uResolution;
  float s=bright(uv,threshold)*.12;
  s+=(bright(uv+r*vec2(.28,.09),threshold)+bright(uv+r*vec2(-.21,.24),threshold)
     +bright(uv+r*vec2(-.12,-.32),threshold)+bright(uv+r*vec2(.22,-.24),threshold))*.09;
  s+=(bright(uv+r*vec2(.53,.35),threshold)+bright(uv+r*vec2(-.41,.53),threshold)
     +bright(uv+r*vec2(-.51,-.33),threshold)+bright(uv+r*vec2(.36,-.55),threshold))*.075;
  s+=(bright(uv+r*vec2(.91,.13),threshold)+bright(uv+r*vec2(.12,.86),threshold)
     +bright(uv+r*vec2(-.83,-.12),threshold)+bright(uv+r*vec2(-.10,-.91),threshold))*.055;
  return s;
}
vec3 screenBlend(vec3 a,vec3 b){return 1.0-(1.0-a)*(1.0-b);} 
vec3 softLight(vec3 b,vec3 s){return mix(sqrt(max(b,0.0))*(2.0*s-1.0)+2.0*b*(1.0-s),b-(1.0-2.0*s)*b*(1.0-b),step(.5,s));}
vec2 rot2(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c)*p;}
float blob(vec2 uv,vec2 c,vec2 size,float a){vec2 q=rot2(uv-c,a)/max(size,vec2(.001));return exp(-dot(q,q)*2.15);} 
vec3 paletteMap(vec3 base,vec3 lo,vec3 mid,vec3 hi,float amount){
  float y=lum(base);
  vec3 p=mix(lo,mid,smoothstep(.02,.58,y));
  p=mix(p,hi,smoothstep(.42,.98,y));
  vec3 mapped=p*mix(.40,1.32,y);
  return mix(base,clamp(mapped,0.0,1.0),sat(amount));
}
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
vec3 softShoulder(vec3 c){return c/(vec3(1.0)+max(c-vec3(.70),vec3(0.0))*.88);}
vec3 sampleBlur12(vec2 uv,vec2 radius){
  vec3 s=texM(uv)*.20;
  s+=texM(uv+radius*vec2(1,0))*.10;s+=texM(uv+radius*vec2(-1,0))*.10;
  s+=texM(uv+radius*vec2(0,1))*.10;s+=texM(uv+radius*vec2(0,-1))*.10;
  s+=texM(uv+radius*vec2(.8,.8))*.10;s+=texM(uv+radius*vec2(-.8,.8))*.10;
  s+=texM(uv+radius*vec2(.8,-.8))*.10;s+=texM(uv+radius*vec2(-.8,-.8))*.10;
  return s;
}
float beam(vec2 uv,vec2 origin,float angle,float width,float falloff){
  vec2 q=rot2(uv-origin,-angle);
  float fwd=smoothstep(-.08,.06,q.x);
  float w=max(.012,width+max(q.x,0.0)*.12);
  float cross=exp(-(q.y*q.y)/(w*w));
  float fade=exp(-max(q.x,0.0)*falloff);
  return fwd*cross*fade;
}
float smokePlume(vec2 uv,vec2 origin,float width,float height,float wind,float phase){
  float rise=(origin.y-uv.y)/max(height,.05);
  float active=smoothstep(-.08,.05,rise)*(1.0-smoothstep(.92,1.34,rise));
  float slow=fbm(vec2(rise*.64,phase*3.7)+11.0)-.5;
  float center=origin.x+wind*rise+sin((rise+phase)*4.4)*width*.13+slow*width*.34;
  float w=width*(.54+max(rise,0.0)*.92);
  float xn=(uv.x-center)/max(w,.015);
  vec2 p=vec2(xn*.72,rise*1.34);
  vec2 warp=vec2(fbm(p*.64+phase*9.0),fbm(p*.68+phase*15.0))-.5;
  p+=warp*.42;
  float macro=fbm(p*.78+phase*17.0);
  float middle=fbm(p*1.48+phase*29.0);
  float billow=smoothstep(.28,.74,macro*.68+middle*.32);
  float envelope=exp(-xn*xn*1.16)*active;
  float crown=smoothstep(.02,.26,rise)*(1.0-smoothstep(.78,1.28,rise));
  return envelope*crown*(.48+.52*billow);
}
float grain(vec2 uv){return hash21(floor(uv*uResolution)+uSeed*17.0)-.5;}
`;


const HALO_FRAG = HALO_COMMON + EDIT_HEADROOM + `
void main(){
  vec2 uv=vTexCoord;
  vec3 base=tex(uv);
  float y=lum(base);
  vec2 px=vec2(1.0)/uResolution;
  // 旧来のHALOを一定割合で残し、新しい感光と光漏れの表現を同じREVEALに混ぜる。
  float developed=step(.20,uR0.x);
  float leakProfile=step(.64,uR0.x);
  float effect=uLight*uAtmosphere;
  float lightBoost=editBoost(uLight,.70);
  float airBoost=editBoost(uAtmosphere,.82);
  float colorBoost=editBoost(uColor,.90);
  float highlightRoom=1.0-.88*smoothstep(.55,.92,y);
  float glowExtra=(.72*lightBoost+.24*airBoost)*highlightRoom;
  float spillExtra=(.28*lightBoost+.72*airBoost)*highlightRoom;
  float tintExtra=.55*colorBoost;


  vec3 graded=filmResponse(base,sat(uColor*1.18));
  graded=sourceColorMix(base,graded);

  float th=mix(.80,.49,uLight);
  float b1=ringBright(uv,mix(2.0,5.5,uH0.y),th);
  float b2=ringBright(uv,mix(8.0,20.0,uH0.z),th-.035);
  float b3=ringBright(uv,mix(24.0,58.0,uH1.w),th-.085);
  float e=edge(uv,2.0/uResolution.x);
  if(developed>0.0){
    b1=softHighlight(uv,mix(.008,.015,uH0.y),th);
    b2=softHighlight(uv,mix(.022,.052,uH0.z),th-.035);
    b3=softHighlight(uv,mix(.065,.125,uH1.w),th-.085);
    e=0.0;
  }
  float halo=sat((b1*.74+b2*.95+b3*.88)*(.78+uLight*1.52)+e*uAtmosphere*.34);
  if(developed>0.0)halo=sat((b1*.35+b2*.52+b3*.85)*(.25+uLight*.78));

  vec3 blurWide=sampleBlur12(uv,px*mix(8.0,24.0,uH0.x));
  float mist=(.06+.18*uAtmosphere)*smoothstep(.02,.82,halo+b3*.8);
  vec3 outc=mix(graded,blurWide,mist*(1.0-developed));

  vec2 o1=vec2(-.12,mix(.10,.90,uH0.x));
  vec2 o2=vec2(mix(.12,.88,uH1.x),- .10);
  vec2 o3=vec2(1.12,mix(.08,.92,uH2.z));
  float r1=beam(uv,o1,mix(-.30,.32,uH1.z),mix(.025,.090,uH0.w),mix(.45,1.35,uH2.y));
  float r2=beam(uv,o2,mix(.95,1.65,uH2.x),mix(.018,.070,uH1.y),mix(.42,1.18,uH0.z));
  float r3=beam(uv,o3,mix(2.78,3.46,uH2.w),mix(.018,.078,uH1.w),mix(.45,1.28,uH0.y));
  float rayNoise=.72+.28*fbm(uv*2.1+uSeed*.031);
  float rays=sat((r1*.88+r2*.72+r3*.62)*rayNoise*uLight*uAtmosphere);

  vec3 cool=mix(vec3(.56,.80,1.0),vec3(.72,.62,1.0),uH2.x);
  vec3 warm=mix(vec3(1.0,.70,.82),vec3(1.0,.84,.54),uH1.y);
  vec3 haloCol=mix(cool,warm,uH0.w);
  vec3 rayCol=mix(mix(vec3(.72,.92,1.0),vec3(1.0,.66,.86),uH2.z),vec3(1.0,.92,.62),uH2.w*.34);

  if(developed>0.0){
    // 局所の光だけを色づけ、感光材の深い色と柔らかい外側のにじみを分離。
    vec3 innerTint=mix(vec3(1.0,.48,.29),uC2,.44+.40*uR0.w);
    vec3 outerTint=mix(uC0,uC1,.55+.35*uH2.x);
    innerTint=mix(vec3(1.0),innerTint,uColor);
    outerTint=mix(vec3(1.0),outerTint,uColor);
    innerTint=boostLightTint(innerTint,tintExtra);
    outerTint=boostLightTint(outerTint,tintExtra);
    outc=screenBlend(outc,boostScreenEnergy(min(innerTint*b1*uLight*.48+outerTint*(b2*.48+b3*.87)*uLight,vec3(.84)),glowExtra));
    haloCol=mix(haloCol,uC3,.62*uColor);
    rays*=mix(.38,.20,leakProfile);
    halo*=.54;
  }
  outc=screenBlend(outc,boostScreenEnergy(boostLightTint(haloCol,tintExtra)*halo*(.28+1.02*uLight),glowExtra));
  outc=screenBlend(outc,boostScreenEnergy(boostLightTint(rayCol,tintExtra)*rays*(.22+.76*uColor),spillExtra));

  float blow=sat((b1*.05+b2*.13+b3*.19)*uLight*(.92+uAtmosphere*.55));
  outc=mix(outc,vec3(1.0),blow);

  float leakField=smoothstep(.54,.90,fbm(rot2(uv-.5,(uH1.x-.5)*1.4)*mix(.82,1.48,uH0.z)+uSeed*.013));
  leakField*=uAtmosphere*uColor*(.10+.18*uH2.y);
  vec3 leakCol=mix(vec3(.48,.78,1.0),vec3(1.0,.52,.76),uH1.z);
  leakCol=mix(leakCol,vec3(.98,.84,.48),uH2.w*.28);
  outc=screenBlend(outc,boostScreenEnergy(boostLightTint(leakCol,tintExtra)*leakField,spillExtra));
  if(developed>0.0){
    // 見えない画面外の光源。直線状の光線ではなく、感光した色の面を端から広げる。
    vec2 sc=min(uResolution.x,uResolution.y)/uResolution;
    float side=step(.5,uR0.y);
    vec2 origin=vec2(mix(-.13,1.13,side),mix(.06,.94,uH2.z));
    vec2 q=rot2((uv-origin)/sc,(uR0.z-.5)*1.45);
    vec2 sz=vec2(mix(.40,.85,uH0.z),mix(.38,.76,uH1.w));
    float spill=exp(-dot(q/sz,q/sz)*1.35);
    float uneven=.60+.40*fbm(q*.68+vec2(uSeed*.03,7.2));
    float strength=mix(.23,.88,leakProfile)*(.58+.42*uR0.w);
    vec3 spillTint=mix(vec3(1.0),mix(uC1,uC3,.58),uColor);
    outc=screenBlend(outc,boostScreenEnergy(boostLightTint(spillTint,tintExtra)*spill*uneven*effect*strength,spillExtra));
    // 反対側は補色に近い弱い残光。全面を白くするのではなく偏った露光にする。
    vec2 other=vec2(1.0-origin.x,1.0-origin.y);
    float echo=blob(uv,other,vec2(.63,.82),-.45);
    outc=screenBlend(outc,boostScreenEnergy(boostLightTint(mix(vec3(.88),uC0,uColor),tintExtra)*echo*effect*strength*.24,spillExtra));
  }

  float g=grain(uv)*(.010+.018*uAtmosphere);
  outc+=vec3(g);
  gl_FragColor=vec4(clamp(outc,0.0,1.0),1.0);
}`;


const PRISM_COMMON = `
precision highp float;
varying vec2 vTexCoord;
uniform sampler2D uTex;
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
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;

float sat(float x){return clamp(x,0.0,1.0);} 
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec2 mirrorUV(vec2 uv){vec2 q=mod(uv,2.0);return 1.0-abs(q-1.0);} 
vec3 tex(vec2 uv){return texture2D(uTex,clamp(uv,0.0,1.0)).rgb;}
vec3 texM(vec2 uv){return texture2D(uTex,mirrorUV(uv)).rgb;}
float hash21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);} 
float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.0-15.0)+10.0);float a=hash21(i),b=hash21(i+vec2(1,0)),c=hash21(i+vec2(0,1)),d=hash21(i+vec2(1,1));return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);} 
float fbm(vec2 p){float v=0.0,a=.5;mat2 m=mat2(1.53,1.17,-1.17,1.53);for(int i=0;i<6;i++){v+=a*noise2(p);p=m*p+17.13;a*=.5;}return v;}
float ridge(float x){return 1.0-abs(2.0*x-1.0);}
float edge(vec2 uv,float px){vec2 dx=vec2(px,0),dy=vec2(0,px);float ex=abs(lum(texM(uv+dx))-lum(texM(uv-dx)));float ey=abs(lum(texM(uv+dy))-lum(texM(uv-dy)));return sat((ex+ey)*2.15);} 
float bright(vec2 uv,float t){float y=lum(texM(uv));return smoothstep(t-.055,t+.075,y)*sat((y-t+.08)/(1.08-t));}
float ringBright(vec2 uv,float r,float t){vec2 px=vec2(1.0)/uResolution;vec2 x=vec2(r*px.x,0),y=vec2(0,r*px.y);float s=0.0;s+=bright(uv+x,t);s+=bright(uv-x,t);s+=bright(uv+y,t);s+=bright(uv-y,t);s+=bright(uv+x+y,t);s+=bright(uv+x-y,t);s+=bright(uv-x+y,t);s+=bright(uv-x-y,t);return s*.125;}

// 抽出された光量を滑らかにつなぐ。色や被写体の複製ではなく光だけを混ぜる。
float softHighlight(vec2 uv,float radius,float threshold){
  vec2 r=radius*min(uResolution.x,uResolution.y)/uResolution;
  float s=bright(uv,threshold)*.12;
  s+=(bright(uv+r*vec2(.28,.09),threshold)+bright(uv+r*vec2(-.21,.24),threshold)
     +bright(uv+r*vec2(-.12,-.32),threshold)+bright(uv+r*vec2(.22,-.24),threshold))*.09;
  s+=(bright(uv+r*vec2(.53,.35),threshold)+bright(uv+r*vec2(-.41,.53),threshold)
     +bright(uv+r*vec2(-.51,-.33),threshold)+bright(uv+r*vec2(.36,-.55),threshold))*.075;
  s+=(bright(uv+r*vec2(.91,.13),threshold)+bright(uv+r*vec2(.12,.86),threshold)
     +bright(uv+r*vec2(-.83,-.12),threshold)+bright(uv+r*vec2(-.10,-.91),threshold))*.055;
  return s;
}
vec3 screenBlend(vec3 a,vec3 b){return 1.0-(1.0-a)*(1.0-b);} 
vec3 softLight(vec3 b,vec3 s){return mix(sqrt(max(b,0.0))*(2.0*s-1.0)+2.0*b*(1.0-s),b-(1.0-2.0*s)*b*(1.0-b),step(.5,s));}
vec2 rot2(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c)*p;}
float blob(vec2 uv,vec2 c,vec2 size,float a){vec2 q=rot2(uv-c,a)/max(size,vec2(.001));return exp(-dot(q,q)*2.15);} 
vec3 paletteMap(vec3 base,vec3 lo,vec3 mid,vec3 hi,float amount){
  float y=lum(base);
  vec3 p=mix(lo,mid,smoothstep(.02,.58,y));
  p=mix(p,hi,smoothstep(.42,.98,y));
  vec3 mapped=p*mix(.40,1.32,y);
  return mix(base,clamp(mapped,0.0,1.0),sat(amount));
}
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
vec3 softShoulder(vec3 c){return c/(vec3(1.0)+max(c-vec3(.70),vec3(0.0))*.88);}
vec3 sampleBlur12(vec2 uv,vec2 radius){
  vec3 s=texM(uv)*.20;
  s+=texM(uv+radius*vec2(1,0))*.10;s+=texM(uv+radius*vec2(-1,0))*.10;
  s+=texM(uv+radius*vec2(0,1))*.10;s+=texM(uv+radius*vec2(0,-1))*.10;
  s+=texM(uv+radius*vec2(.8,.8))*.10;s+=texM(uv+radius*vec2(-.8,.8))*.10;
  s+=texM(uv+radius*vec2(.8,-.8))*.10;s+=texM(uv+radius*vec2(-.8,-.8))*.10;
  return s;
}
float beam(vec2 uv,vec2 origin,float angle,float width,float falloff){
  vec2 q=rot2(uv-origin,-angle);
  float fwd=smoothstep(-.08,.06,q.x);
  float w=max(.012,width+max(q.x,0.0)*.12);
  float cross=exp(-(q.y*q.y)/(w*w));
  float fade=exp(-max(q.x,0.0)*falloff);
  return fwd*cross*fade;
}
float smokePlume(vec2 uv,vec2 origin,float width,float height,float wind,float phase){
  float rise=(origin.y-uv.y)/max(height,.05);
  float active=smoothstep(-.08,.05,rise)*(1.0-smoothstep(.92,1.34,rise));
  float slow=fbm(vec2(rise*.64,phase*3.7)+11.0)-.5;
  float center=origin.x+wind*rise+sin((rise+phase)*4.4)*width*.13+slow*width*.34;
  float w=width*(.54+max(rise,0.0)*.92);
  float xn=(uv.x-center)/max(w,.015);
  vec2 p=vec2(xn*.72,rise*1.34);
  vec2 warp=vec2(fbm(p*.64+phase*9.0),fbm(p*.68+phase*15.0))-.5;
  p+=warp*.42;
  float macro=fbm(p*.78+phase*17.0);
  float middle=fbm(p*1.48+phase*29.0);
  float billow=smoothstep(.28,.74,macro*.68+middle*.32);
  float envelope=exp(-xn*xn*1.16)*active;
  float crown=smoothstep(.02,.26,rise)*(1.0-smoothstep(.78,1.28,rise));
  return envelope*crown*(.48+.52*billow);
}
float grain(vec2 uv){return hash21(floor(uv*uResolution)+uSeed*17.0)-.5;}

vec3 prismSpectrum(float t){
  t=fract(t);
  return clamp(.54+.46*cos(6.2831853*(t+vec3(.00,.67,.33))),0.0,1.0);
}
float prismArc(vec2 uv,vec2 center,float radius,float width,float phase){
  vec2 q=uv-center;
  float d=abs(length(q)-radius);
  float ring=exp(-(d*d)/max(width*width,.000025));
  float ang=atan(q.y,q.x);
  float gate=.18+.82*smoothstep(.12,.92,.5+.5*sin(ang*2.25+phase));
  return ring*gate;
}
`;


const PRISM_FRAG = PRISM_COMMON + EDIT_HEADROOM + `
void main(){
  vec2 uv=vTexCoord;
  vec3 base=tex(uv);
  vec2 sc=min(uResolution.x,uResolution.y)/uResolution;
  float effect=uLight*uAtmosphere;
  float lightBoost=editBoost(uLight,.70);
  float airBoost=editBoost(uAtmosphere,.82);
  float colorBoost=editBoost(uColor,.90);
  float highlightRoom=1.0-.65*smoothstep(.60,.95,lum(base));
  float projectionExtra=(.68*lightBoost+.56*airBoost)*highlightRoom;
  float tintExtra=.60*colorBoost;

  float causticProfile=1.0-step(.34,uR0.x);
  float fanProfile=step(.34,uR0.x)*(1.0-step(.70,uR0.x));
  float ghostProfile=step(.70,uR0.x);
  // PRISMでは全体のフィルム色調を主役にせず、色を分離した光の投影にする。
  vec3 scene=filmResponse(base,sat(uColor*.40));
  scene=sourceColorMix(base,scene);

  // Three soft optical volumes: no hard polygon masks.
  float a0=mix(-2.65,2.65,uH0.x);
  float a1=a0+mix(.62,1.46,uH1.x);
  float a2=a0-mix(.54,1.24,uH2.x);
  vec2 d0=vec2(cos(a0),sin(a0));
  vec2 d1=vec2(cos(a1),sin(a1));
  vec2 d2=vec2(cos(a2),sin(a2));

  vec2 c0=vec2(mix(.08,.92,uH0.y),mix(.10,.90,uH1.y));
  vec2 c1=vec2(mix(.08,.92,uH2.y),mix(.12,.88,uH0.w));
  vec2 c2=vec2(mix(.10,.90,uH1.z),mix(.10,.90,uH2.w));
  float z0=blob(uv,c0,vec2(mix(.18,.42,uH0.z),mix(.11,.30,uH1.w)),a0);
  float z1=blob(uv,c1,vec2(mix(.15,.36,uH1.x),mix(.10,.27,uH2.z)),a1);
  float z2=blob(uv,c2,vec2(mix(.14,.32,uH2.x),mix(.09,.24,uH0.y)),a2);
  float zone=sat(z0*.92+z1*.84+z2*.76);

  float n0=fbm(rot2(uv-.5,a0)*1.72+vec2(uSeed*.013,7.0));
  float n1=fbm(rot2(uv-.5,a1)*2.16+vec2(17.0,uSeed*.017));
  vec2 flow=vec2(noise2(uv*2.8+vec2(uSeed,3.0))-.5,noise2(uv*2.6+vec2(11.0,uSeed))-.5);

  // 光量を抽出してから分光。元写真のRGBや輪郭を移動させない。
  float shift=mix(.025,.14,uLight)*(.52+.48*uAtmosphere);
  vec2 v0=(d0*(.58+.58*z0)+flow*.15)*sc*shift;
  vec2 v1=(d1*(.53+.52*z1)-flow*.13)*sc*shift;
  vec2 v2=(d2*(.49+.48*z2)+flow*.11)*sc*shift;
  float threshold=mix(.77,.42,uLight);
  float g0=softHighlight(uv+v0,.049,threshold);
  float g1=softHighlight(uv-v1,.054,threshold);
  float g2=softHighlight(uv+v2,.058,threshold);
  float hi=bright(uv,threshold);
  float ambient=lum(base);
  float phase=uR0.y;
  vec3 t0=mix(prismSpectrum(phase),mix(uC0,uC1,.72),.17);
  vec3 t1=mix(prismSpectrum(phase+.333),uC2,.14);
  vec3 t2=mix(prismSpectrum(phase+.667),uC3,.17);
  t0=mix(vec3(1.0),t0,sat(uColor*1.08));
  t1=mix(vec3(1.0),t1,sat(uColor*1.08));
  t2=mix(vec3(1.0),t2,sat(uColor*1.08));
  t0=boostLightTint(t0,tintExtra);t1=boostLightTint(t1,tintExtra);t2=boostLightTint(t2,tintExtra);
  vec3 outc=scene;
  float projection=(.76+.58*uR0.w)*effect;
  vec3 projected=t0*z0*(g0*1.12+.18+.13*ambient)+t1*z1*(g1*1.02+.17+.13*ambient)+t2*z2*(g2*.96+.16+.12*ambient);
  outc=screenBlend(outc,boostScreenEnergy(clamp(projected*projection,0.0,.78),projectionExtra));

  // 色光の帯は少数の幅広い面。規則的な格子や細い虹の線にしない。
  vec2 q0=rot2((uv-.5)/sc,a0);
  vec2 q1=rot2((uv-.5)/sc,a1);
  float drift=(n0-.5)*.32;
  float bandDistance=(q0.x+drift-(uH1.z-.5)*.42)/mix(.13,.30,uH0.z);
  float band0=exp(-bandDistance*bandDistance);
  float bandDistance1=(q1.x*.72+q1.y*.34+(n1-.5)*.26-(uH2.z-.5)*.38)/mix(.12,.23,uH1.w);
  float band1=exp(-bandDistance1*bandDistance1);
  float fanGate=(.22+.91*fanProfile)*projection;
  // 扇状の一つの光の中でも波長が連続して変わる。淡い帯ではなく光そのものの色。
  vec3 spectralRibbon=mix(vec3(1.0),prismSpectrum(phase+q0.x*1.24+n0*.28),sat(uColor*1.08));
  outc=screenBlend(outc,boostScreenEnergy(boostLightTint(spectralRibbon,tintExtra)*band0*(.36+.61*g0)*fanGate*(.32+.68*zone),projectionExtra));
  outc=screenBlend(outc,boostScreenEnergy(t2*band1*(.27+.58*g2)*fanGate*(.28+.72*zone),projectionExtra));

  // 厚みのあるガラスから零れる色光。高周波の線ではなく面として残す。
  float ca0=pow(ridge(fbm(rot2(uv-c0,a1)*2.4+uSeed*.021)),mix(2.7,4.4,causticProfile))*z0;
  float ca1=pow(ridge(fbm(rot2(uv-c1,a2)*2.8+17.0+uSeed*.018)),mix(3.0,4.6,causticProfile))*z1;
  float ca2=pow(ridge(fbm(rot2(uv-c2,a0)*3.0+31.0+uSeed*.015)),mix(3.2,4.8,causticProfile))*z2;
  float caGate=(.25+1.52*causticProfile)*projection;
  outc=screenBlend(outc,boostScreenEnergy(min(t0*ca0*(.44+.78*g0)*caGate,vec3(.70)),projectionExtra));
  outc=screenBlend(outc,boostScreenEnergy(min(t1*ca1*(.39+.73*g1)*caGate,vec3(.70)),projectionExtra));
  outc=screenBlend(outc,boostScreenEnergy(min(t2*ca2*(.36+.70*g2)*caGate,vec3(.70)),projectionExtra));

  // Large spectral rays give each REVEAL a clear optical event.
  float side=step(.5,uH2.z);
  vec2 src=vec2(mix(-.12,1.12,side),mix(.08,.86,uH0.x));
  vec2 aim=vec2(.50,.48)-src;
  float ba=atan(aim.y,aim.x);
  float bs=mix(.09,.29,uH1.x);
  float br0=beam(uv,src,ba-bs,mix(.048,.092,uH0.w),mix(.34,.82,uH2.y));
  float br1=beam(uv,src,ba,mix(.062,.115,uH1.y),mix(.28,.72,uH0.z));
  float br2=beam(uv,src,ba+bs,mix(.038,.076,uH2.w),mix(.38,.90,uH1.z));
  float rayNoise=.68+.32*fbm(uv*1.9+vec2(uSeed*.027,9.0));
  float rayGate=projection*(.30+.70*fanProfile)*(.48+.52*zone)*rayNoise;
  outc=screenBlend(outc,boostScreenEnergy(t0*br0*rayGate*.48,projectionExtra));
  outc=screenBlend(outc,boostScreenEnergy(t1*br1*rayGate*.63,projectionExtra));
  outc=screenBlend(outc,boostScreenEnergy(t2*br2*rayGate*.38,projectionExtra));

  // 光学的な反射像: 柔らかい色の残光で、元写真の二重像にはしない。
  float arc0=prismArc(uv,c0,mix(.16,.52,uH2.x),mix(.026,.055,uH1.w),uSeed*.13);
  float arc1=prismArc(uv,c2,mix(.14,.46,uH1.y),mix(.020,.048,uH0.w),uSeed*.19+2.0);
  float ghostGate=projection*(.17+.83*ghostProfile);
  outc=screenBlend(outc,boostScreenEnergy(t1*arc0*z0*ghostGate*(.29+.55*g1),projectionExtra));
  outc=screenBlend(outc,boostScreenEnergy(t2*arc1*z2*ghostGate*(.23+.50*g2),projectionExtra));

  float rb1=softHighlight(uv,mix(.015,.038,uH1.w),mix(.70,.47,uLight));
  float rb2=softHighlight(uv,mix(.050,.092,uH0.z),mix(.66,.43,uLight));
  float bloom=sat((rb1*.62+rb2*.62+hi*.20)*uLight);
  outc=screenBlend(outc,boostScreenEnergy(mix(t0,t1,n0)*bloom*(.14+.24*uAtmosphere),projectionExtra));
  outc+=vec3(grain(uv)*(.006+.006*uAtmosphere));
  gl_FragColor=vec4(clamp(outc,0.0,1.0),1.0);
}
`;


const SMOKE_COMMON = `
precision highp float;
varying vec2 vTexCoord;
uniform sampler2D uTex;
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
vec2 mirrorUV(vec2 uv){vec2 q=mod(uv,2.0);return 1.0-abs(q-1.0);}
vec3 texM(vec2 uv){return texture2D(uTex,mirrorUV(uv)).rgb;}
float hash21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);float a=hash21(i),b=hash21(i+vec2(1,0)),c=hash21(i+vec2(0,1)),d=hash21(i+vec2(1,1));return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
float fbm4(vec2 p){float v=0.0,a=.52;mat2 m=mat2(1.57,1.11,-1.11,1.57);for(int i=0;i<4;i++){v+=a*noise2(p);p=m*p+13.71;a*=.48;}return v;}
float ridge(float x){return 1.0-abs(2.0*x-1.0);}
vec2 rot2(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c)*p;}
float blob(vec2 uv,vec2 c,vec2 size,float a){vec2 q=rot2(uv-c,a)/max(size,vec2(.001));return exp(-dot(q,q)*2.05);}
// 元画像の細部ではなく、周辺の光量だけを抽出する。距離は画像の短辺に合わせる。
float diffuseLight(vec2 uv,float radius){
  vec2 r=radius*min(uResolution.x,uResolution.y)/uResolution;
  float s=lum(texM(uv))*.12;
  s+=lum(texM(uv+r*vec2(1,0)))*.12;s+=lum(texM(uv-r*vec2(1,0)))*.12;
  s+=lum(texM(uv+r*vec2(0,1)))*.12;s+=lum(texM(uv-r*vec2(0,1)))*.12;
  s+=lum(texM(uv+r*vec2(.64,.64)))*.10;s+=lum(texM(uv-r*vec2(.64,.64)))*.10;
  s+=lum(texM(uv+r*vec2(.64,-.64)))*.10;s+=lum(texM(uv+r*vec2(-.64,.64)))*.10;
  return s;
}
vec3 softShoulder(vec3 c){return c/(vec3(1.0)+max(c-vec3(.72),vec3(0.0))*.90);}
float grain(vec2 uv){return hash21(floor(uv*uResolution)+uSeed*17.0)-.5;}
// 色の周期の継ぎ目だけを滑らかにつなぎ、強い散乱光にも色の段差を作らない。
vec3 spectralColor(float t){
  t=fract(t);
  vec3 rb=.56+.44*cos(6.2831853*(t+vec3(.00,.67,.33)));
  vec3 a=mix(uC0,uC1,smoothstep(.00,.48,t));
  vec3 b=mix(uC2,uC3,smoothstep(.52,1.00,t));
  vec3 pal=mix(a,b,smoothstep(.28,.72,t));
  vec3 seam=mix(uC3,uC0,.5);
  pal=mix(seam,pal,smoothstep(0.0,.12,t)*(1.0-smoothstep(.88,1.0,t)));
  return clamp(mix(pal,rb,.18+.22*uColor),0.0,1.12);
}
vec3 sourceColorRecovery(vec3 base,vec3 processed){float keep=sat(uSourceColor);keep=keep*keep*(3.0-2.0*keep);float yp=max(lum(processed),.002),yb=max(lum(base),.018);vec3 src=clamp(base*(yp/yb),0.0,1.30);vec3 pc=processed-vec3(yp);vec3 sc=src-vec3(lum(src));return clamp(vec3(yp)+mix(pc,sc,keep),0.0,1.30);}
vec3 smokeGrade(vec3 base){float y=lum(base);vec3 cool=vec3(.92,.97,1.04),warm=vec3(1.03,.99,.94);vec3 gain=mix(cool,warm,uR0.y);vec3 q=base*mix(vec3(1.0),gain,.05+.11*uColor);float yy=max(lum(q),.002);q*=max(y,.004)/yy;return sourceColorRecovery(base,q);}
float smokeTrail(vec2 uv,vec2 origin,float width,float height,float wind,float phase){float rise=(origin.y-uv.y)/max(height,.06);float active=smoothstep(-.16,.10,rise)*(1.0-smoothstep(.78,1.37,rise));float drift=(fbm4(vec2(rise*.88,phase*4.1)+12.0)-.5)*width*1.08;float curl=sin(rise*6.0+phase*6.2831+fbm4(vec2(rise*1.4,phase*8.0))*2.2);float center=origin.x+wind*rise+curl*width*.32+drift;float w=width*(.52+max(rise,0.0)*1.05)*(.81+.19*sin(rise*6.0+phase*3.0));float xn=(uv.x-center)/max(abs(w),.014);vec2 p=vec2(xn*.62,rise*1.12);float macro=fbm4(p*.82+phase*19.0);float inner=fbm4(p*1.66+phase*31.0);float body=exp(-xn*xn*1.18)*active;// 密度のゆらぎを少し強め、蒸気の丸みや互いに重なる流れを見せる。
float billow=smoothstep(.15,.84,macro*.66+inner*.34);return body*(.30+.70*billow);}
float beam(vec2 uv,vec2 origin,float angle,float width,float falloff){vec2 q=rot2(uv-origin,-angle);float fwd=smoothstep(-.08,.05,q.x);float w=max(.010,width+max(q.x,0.0)*.10);return fwd*exp(-(q.y*q.y)/(w*w))*exp(-max(q.x,0.0)*falloff);}
`;

const SMOKE_FRAG = SMOKE_COMMON + EDIT_HEADROOM + `
void main(){
  vec2 uv=vTexCoord;vec3 base=texM(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  float highlightRoom=1.0-.94*smoothstep(.50,.90,lum(base));
  float lightBoost=editBoost(uLight,.70)*highlightRoom;
  float airBoost=editBoost(uAtmosphere,.82)*(.18+.82*highlightRoom);
  float colorBoost=editBoost(uColor,.90);
  vec3 graded=smokeGrade(base);

  vec2 o0=vec2(mix(.00,.24,uH0.y),mix(.88,1.10,uH0.z));
  vec2 o1=vec2(mix(.18,.46,uH1.x),mix(.84,1.08,uH1.y));
  vec2 o2=vec2(mix(.48,.78,uH2.x),mix(.86,1.10,uH2.y));
  vec2 o3=vec2(mix(.72,.98,uR0.z),mix(.88,1.12,uR1.x));
  float t0=smokeTrail(uv,o0,mix(.10,.25,uH0.x),mix(.78,1.18,uH1.w),mix(-.26,.18,uH1.z),uH0.w);
  float t1=smokeTrail(uv,o1,mix(.10,.23,uH2.z),mix(.74,1.12,uH2.w),mix(-.22,.22,uH0.w),uH1.y+.31);
  float t2=smokeTrail(uv,o2,mix(.09,.21,uH1.x),mix(.70,1.08,uH0.z),mix(-.20,.20,uH2.x),uH2.z+.63);
  float t3=smokeTrail(uv,o3,mix(.07,.17,uR0.y),mix(.62,.96,uR1.z),mix(-.16,.16,uR0.x),uR1.y+.17);
  float macro=fbm4(uv*.64+vec2(uSeed*.010,7.4));float inner=fbm4(uv*1.92+vec2(uSeed*.018,31.7));
  float curl=fbm4(rot2(uv-.5,(uR2.x-.5)*1.4)*vec2(.92,1.58)+vec2(22.0,uSeed*.014));
  float raw=(t0*1.12+t1*.98+t2*.86+t3*.62)*(.76+.40*macro);
  float hollow=smoothstep(.48,.93,fbm4(uv*1.18+vec2(44.0,uSeed*.012)));raw*=1.0-hollow*.39;
  float floorFog=blob(uv,vec2(mix(.16,.84,uR1.x),mix(.84,1.00,uR1.y)),vec2(mix(.24,.58,uR0.z),mix(.06,.14,uR1.z)),mix(-.30,.30,uR0.y));
  floorFog*=smoothstep(.20,.88,curl)*(.12+.33*uAtmosphere)*(1.0+.28*airBoost);
  // 飽和した煙の柱を作らず、重なりが滑らかに増える密度応答。
  float richness=mix(.86,1.24,uR2.x);
  float density=(1.0-exp(-max(raw+floorFog*.54,0.0)*(1.05+2.22*uAtmosphere)*richness*(1.0+.60*airBoost)))*(.18+.82*uAtmosphere);
  // 煙の内側の厚みは連続した関数で変化。硬い白いマスクにしない。
  density*=.84+.18*inner;
  float illumination=diffuseLight(uv,mix(.025,.052,uH1.w));

  float phase=inner*.72+curl*.44+uR2.y;
  vec3 sigma=mix(vec3(1.00,1.025,1.055),vec3(1.045,1.01,.985),.5+.5*sin(phase*6.2831853));
  sigma=mix(sigma,vec3(1.0),.44+.42*uSourceColor);
  vec3 trans=exp(-sigma*(density*(.57+1.10*uAtmosphere)*(1.0+.18*airBoost)+floorFog*.26));
  float transY=dot(trans,vec3(.333333));

  vec3 neutral=mix(vec3(.88,.94,1.0),vec3(1.0,.965,.895),uR0.y);
  neutral=mix(neutral,spectralColor(.18+phase*.36),.11*uColor*(1.0+.90*colorBoost));
  float ambientScatter=(1.0-transY)*(.30+.40*illumination+.17*sqrt(illumination)+.13*uLight+.14*lightBoost+.045*airBoost);
  vec3 smoky=base*trans+neutral*ambientScatter;
  float whiteCore=pow(density,1.42)*(.035+.095*uAtmosphere)*(.48+.52*illumination)*(1.0+.50*airBoost);
  smoky=mix(smoky,neutral,whiteCore);

  // 輝度の輪郭を抽出しない。光の周囲で蒸気がうっすら明るくなる。
  float hi=smoothstep(.30,.87,illumination);
  float rim=hi*density*(.32+.84*uLight);
  vec3 rimCol=mix(vec3(.985,.992,1.0),spectralColor(.16+phase*.38+uR1.w),.10+.16*uColor+.14*colorBoost);
  smoky+=rimCol*rim*(.12+.27*uLight)*(1.0+.55*lightBoost);

  float side=step(.5,uR2.z);vec2 src=vec2(mix(-.12,1.12,side),mix(.10,.76,uR2.w));vec2 aim=vec2(.50,.48)-src;float a=atan(aim.y,aim.x);float spread=mix(.10,.30,uR1.x);
  float br0=beam(uv,src,a-spread,mix(.036,.080,uH0.w),mix(.30,.72,uR0.x));
  float br1=beam(uv,src,a,mix(.045,.092,uH1.y),mix(.26,.66,uR1.y));
  float br2=beam(uv,src,a+spread,mix(.030,.074,uH2.w),mix(.34,.78,uR1.z));
  float smokeGate=sat(density*.94+floorFog*.42);float rayAmt=uLight*uAtmosphere*smokeGate*(.30+.65*uR2.x)*(.15+.85*sqrt(illumination))*(1.0+.58*lightBoost+.25*airBoost);
  vec3 rayColor0=mix(vec3(1.0,.985,.97),spectralColor(.05+uR0.x),.15+.13*uColor);vec3 rayColor1=mix(vec3(.97,.99,1.0),spectralColor(.43+uR1.x),.15+.13*uColor);vec3 rayColor2=mix(vec3(.99,.98,1.0),spectralColor(.80+uR2.y),.15+.13*uColor);
  smoky+=rayColor0*br0*rayAmt*.10+rayColor1*br1*rayAmt*.14+rayColor2*br2*rayAmt*.085;

  float filament=pow(ridge(inner),2.7)*density*smoothstep(.15,.90,curl);vec3 filCol=mix(vec3(.985,.992,1.0),spectralColor(.30+inner+uR1.w),.12+.16*uColor);
  smoky+=filCol*filament*(.027+.080*uLight)*(1.0+.5*lightBoost);
  float shadowPocket=(1.0-smoothstep(.28,.70,curl))*density*uAtmosphere*(.037+.063*uR0.w);smoky*=1.0-shadowPocket;

  float mixMask=sat(density*(.88+.27*uAtmosphere)+floorFog*.18);vec3 outc=mix(graded,smoky,mixMask);
  outc+=vec3(grain(uv)*(.003+.007*uAtmosphere));outc=mix(outc,softShoulder(outc),.46);gl_FragColor=vec4(clamp(outc,0.0,1.0),1.0);
}
`;

const VEIL_COMMON = `
precision highp float;
varying vec2 vTexCoord;
uniform sampler2D uTex;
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
vec2 mirrorUV(vec2 uv){vec2 q=mod(uv,2.0);return 1.0-abs(q-1.0);}
vec3 texM(vec2 uv){return texture2D(uTex,mirrorUV(uv)).rgb;}
float hash21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);float a=hash21(i),b=hash21(i+vec2(1,0)),c=hash21(i+vec2(0,1)),d=hash21(i+vec2(1,1));return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
float fbm4(vec2 p){float v=0.0,a=.52;mat2 m=mat2(1.57,1.11,-1.11,1.57);for(int i=0;i<4;i++){v+=a*noise2(p);p=m*p+13.71;a*=.48;}return v;}
vec2 rot2(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c)*p;}
// 元画像の細部ではなく、周辺の光量だけを抽出する。距離は画像の短辺に合わせる。
float diffuseLight(vec2 uv,float radius){
  vec2 r=radius*min(uResolution.x,uResolution.y)/uResolution;
  float s=lum(texM(uv))*.12;
  s+=lum(texM(uv+r*vec2(1,0)))*.12;s+=lum(texM(uv-r*vec2(1,0)))*.12;
  s+=lum(texM(uv+r*vec2(0,1)))*.12;s+=lum(texM(uv-r*vec2(0,1)))*.12;
  s+=lum(texM(uv+r*vec2(.64,.64)))*.10;s+=lum(texM(uv-r*vec2(.64,.64)))*.10;
  s+=lum(texM(uv+r*vec2(.64,-.64)))*.10;s+=lum(texM(uv+r*vec2(-.64,.64)))*.10;
  return s;
}
vec3 softShoulder(vec3 c){return c/(vec3(1.0)+max(c-vec3(.72),vec3(0.0))*.90);}
float grain(vec2 uv){return hash21(floor(uv*uResolution)+uSeed*17.0)-.5;}
vec3 sourceColorRecovery(vec3 base,vec3 processed){float keep=sat(uSourceColor);keep=keep*keep*(3.0-2.0*keep);float yp=max(lum(processed),.002),yb=max(lum(base),.018);vec3 src=clamp(base*(yp/yb),0.0,1.30);vec3 pc=processed-vec3(yp);vec3 sc=src-vec3(lum(src));return clamp(vec3(yp)+mix(pc,sc,keep),0.0,1.30);}
vec3 veilGrade(vec3 base){float y=lum(base);vec3 gain=mix(vec3(.97,1.00,1.04),vec3(1.03,.98,1.00),uR0.y);vec3 q=base*mix(vec3(1.0),gain,.04+.10*uColor);float yy=max(lum(q),.002);q*=max(y,.004)/yy;return sourceColorRecovery(base,q);}

// 端点の異なる色列を循環させない。Bezier型の連続補間で色をつなぐ。
vec3 veilPalette(float t){
  float k=clamp(t,0.0,1.0);
  vec3 a=mix(uC0,uC1,k),b=mix(uC1,uC2,k),c=mix(uC2,uC3,k);
  return mix(mix(a,b,k),mix(b,c,k),k);
}
// 連続した波長の応答。位相をfractで折り返さず、周期関数のまま使う。
vec3 transmittedTint(float phase,float palettePosition){
  vec3 pearl=.58+.42*cos(6.2831853*(phase+vec3(.00,.333333,.666667)));
  return mix(veilPalette(palettePosition),pearl,.52);
}
`;

const VEIL_FRAG = VEIL_COMMON + EDIT_HEADROOM + `
void main(){
  vec2 uv=vTexCoord;vec3 base=texM(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  float lightBoost=editBoost(uLight,.70);
  float airBoost=editBoost(uAtmosphere,.82);
  float colorBoost=editBoost(uColor,.90);
  vec3 graded=veilGrade(base);

  // 透過する光の厚みを、広い非周期の場として構成する。
  // 写真の座標に変形を加えたり、折り目・楕円・円弧を描画したりしない。
  vec2 sc=min(uResolution.x,uResolution.y)/uResolution;
  vec2 q=(uv-.5)/sc;
  float angle=mix(-1.15,1.15,uH0.x);
  vec2 p=rot2(q,angle);
  vec2 seed=vec2(uSeed*.016,12.1+uR0.y*9.0);
  vec2 flow=vec2(fbm4(p*.61+seed),fbm4(p*.67+seed+21.0))-.5;
  p+=flow*.42;
  float broad=fbm4(p*vec2(.58,1.02)+seed+3.7);
  float layer=fbm4(rot2(q,(uR1.x-.5)*1.7)*vec2(.88,1.25)+seed+26.3);
  float detail=fbm4(p*vec2(1.32,1.92)+seed+47.1);
  float depth=broad*.62+layer*.30+detail*.08;
  float permeability=smoothstep(.13,.85,depth);
  float membrane=(1.0-exp(-permeability*(.55+1.72*uAtmosphere)*(1.0+.70*airBoost)))*(.16+.84*uAtmosphere);

  // 二層の透過光は位相が連続して変化する。パレットが切り替わる境目は存在しない。
  float phase=uR2.z+(broad-.5)*.82+(layer-.5)*.54+p.x*.13;
  vec3 tint0=transmittedTint(phase,smoothstep(.10,.87,broad));
  vec3 tint1=transmittedTint(phase+.27+(detail-.5)*.24,smoothstep(.12,.89,layer));
  vec3 tint=mix(tint0,tint1,.22+.33*layer);
  float colorAmount=uColor*(1.0-.64*uSourceColor);
  vec3 chroma=tint-vec3(lum(tint));
  // 中間調を中心に着色し、非常に暗い部分と白い部分の階調を残す。
  float y=lum(base);
  float toneWeight=.48+.52*(1.0-smoothstep(.74,1.0,y));
  vec3 gain=vec3(1.0)+chroma*colorAmount*membrane*toneWeight*1.02*(1.0+.75*colorBoost+.15*airBoost);
  vec3 film=graded*gain;
  float fy=max(lum(film),.002);
  film*=mix(1.0,max(lum(graded),.002)/fy,.78);
  vec3 outc=mix(graded,film,.72+.21*uAtmosphere);

  // 周囲の明るさから拡散光だけを抽出し、透過面の色を薄く重ねる。
  // 反射や光の染みは場の厚みと照明に対応し、独立した幾何図形にしない。
  float illumination=diffuseLight(uv,mix(.032,.067,uH2.z));
  vec3 scatteredTint=mix(vec3(.97,.98,1.0),tint,.40+.31*colorAmount);
  float reflection=membrane*uLight*(.022+.205*sqrt(illumination))*(.70+.30*uAtmosphere)*(1.0+.90*lightBoost+.14*airBoost);
  vec3 lightEnergy=scatteredTint*reflection;
  outc=vec3(1.0)-(vec3(1.0)-outc)*(vec3(1.0)-lightEnergy);
  float milk=membrane*(.017+.041*uAtmosphere)*(.35+.65*illumination)*(1.0+.55*airBoost);
  outc=mix(outc,mix(vec3(1.0),tint,.16*colorAmount*(1.0+.60*colorBoost)),milk);
  outc+=vec3(grain(uv)*(.003+.007*uAtmosphere));
  outc=softShoulder(outc);
  gl_FragColor=vec4(clamp(outc,0.0,1.0),1.0);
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
