'use strict';

// SMOKE — density, transmission and volumetric scattering.
const SMOKE_FRAG = `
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
vec3 tex(vec2 uv){return texture2D(uTex,clamp(uv,0.0,1.0)).rgb;}
// 格子、セル、ハッシュ、剰余による煙密度を使わない。複数の連続波の干渉で乱流を作る。
// 位置・位相・方向が異なるため、単純な縞や輪郭を持たない。
float vaporField(vec2 p){
  float a=sin(dot(p,vec2(2.31,3.17))+.72*sin(dot(p,vec2(.74,-1.28))+1.7));
  float b=sin(dot(p,vec2(-3.76,1.93))+1.11*sin(dot(p,vec2(1.24,1.41))-.63));
  float c=sin(dot(p,vec2(6.17,4.63))+.83*sin(dot(p,vec2(-2.19,2.73))+2.4));
  float d=sin(dot(p,vec2(-8.71,7.38))+1.07*sin(dot(p,vec2(3.14,2.19))+.9));
  return .5+.174*a+.129*b+.079*c+.036*d;
}
vec2 rot2(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c)*p;}
float blob(vec2 uv,vec2 c,vec2 size,float a){vec2 q=rot2(uv-c,a)/max(size,vec2(.001));return exp(-dot(q,q)*2.05);}
// 光源の強さは離れた固定領域から集約する。移動した写真の輪郭を煙へ投影しない。
float smokeMeter(vec2 anchor){
  vec2 r=vec2(.14,.13);
  return lum(tex(anchor))*.32
    +(lum(tex(anchor+vec2(r.x,0.)))+lum(tex(anchor-vec2(r.x,0.)))
      +lum(tex(anchor+vec2(0.,r.y)))+lum(tex(anchor-vec2(0.,r.y))))*.17;
}
float diffuseLight(vec2 uv){
  float a=smokeMeter(vec2(.22,.20)),b=smokeMeter(vec2(.78,.20));
  float c=smokeMeter(vec2(.22,.80)),d=smokeMeter(vec2(.78,.80));
  return mix(mix(a,b,uv.x),mix(c,d,uv.x),uv.y);
}
float smokeTrail(vec2 uv,vec2 origin,float width,float height,float wind,float phase){float rise=(origin.y-uv.y)/max(height,.06);float active=smoothstep(-.16,.10,rise)*(1.0-smoothstep(.78,1.37,rise));float drift=(vaporField(vec2(rise*.88,phase*4.1)+12.0)-.5)*width*1.08;float curl=sin(rise*6.0+phase*6.2831+vaporField(vec2(rise*1.4,phase*8.0))*2.2);float center=origin.x+wind*rise+curl*width*.32+drift;float positiveRise=.5*(rise+sqrt(rise*rise+.0004));float w=width*(.52+positiveRise*1.05)*(.81+.19*sin(rise*6.0+phase*3.0));float xn=(uv.x-center)/max(abs(w),.014);vec2 p=vec2(xn*.62,rise*1.12);float macro=vaporField(p*.82+phase*19.0);float inner=vaporField(p*1.66+phase*31.0);float body=exp(-xn*xn*1.18)*active;// 密度のゆらぎを少し強め、蒸気の丸みや互いに重なる流れを見せる。
float billow=smoothstep(.15,.84,macro*.66+inner*.34);return body*(.30+.70*billow);}

void main(){
  vec2 uv=vTexCoord;vec3 base=tex(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  float light=uLight*(1.0+.42*pow(uLight,5.0));
  float air=uAtmosphere*(1.0+.38*pow(uAtmosphere,5.0));
  vec2 o0=vec2(mix(.00,.24,uH0.y),mix(.88,1.10,uH0.z));
  vec2 o1=vec2(mix(.18,.46,uH1.x),mix(.84,1.08,uH1.y));
  vec2 o2=vec2(mix(.48,.78,uH2.x),mix(.86,1.10,uH2.y));
  vec2 o3=vec2(mix(.72,.98,uR0.z),mix(.88,1.12,uR1.x));
  float t0=smokeTrail(uv,o0,mix(.10,.25,uH0.x),mix(.78,1.18,uH1.w),mix(-.26,.18,uH1.z),uH0.w);
  float t1=smokeTrail(uv,o1,mix(.10,.23,uH2.z),mix(.74,1.12,uH2.w),mix(-.22,.22,uH0.w),uH1.y+.31);
  float t2=smokeTrail(uv,o2,mix(.09,.21,uH1.x),mix(.70,1.08,uH0.z),mix(-.20,.20,uH2.x),uH2.z+.63);
  float t3=smokeTrail(uv,o3,mix(.07,.17,uR0.y),mix(.62,.96,uR1.z),mix(-.16,.16,uR0.x),uR1.y+.17);
  float macro=vaporField(uv*.64+vec2(uSeed*.010,7.4));float inner=vaporField(uv*1.92+vec2(uSeed*.018,31.7));
  float curl=vaporField(rot2(uv-.5,(uR2.x-.5)*1.4)*vec2(.92,1.58)+vec2(22.0,uSeed*.014));
  float raw=(t0*1.12+t1*.98+t2*.86+t3*.62)*(.76+.40*macro);
  float hollow=smoothstep(.48,.93,vaporField(uv*1.18+vec2(44.0,uSeed*.012)));raw*=1.0-hollow*.39;
  float floorFog=blob(uv,vec2(mix(.16,.84,uR1.x),mix(.84,1.00,uR1.y)),vec2(mix(.24,.58,uR0.z),mix(.06,.14,uR1.z)),mix(-.30,.30,uR0.y));
  floorFog*=smoothstep(.20,.88,curl)*(.12+.36*air);
  // 煙の光学深度。下部の霧、細い流れ、互いに重なる煙を別々に保持。
  float richness=mix(.86,1.24,uR2.x);
  float density=(1.0-exp(-max(raw+floorFog*.54,0.0)*(1.05+2.35*air)*richness))*(.12+.88*uAtmosphere);
  density*=.84+.18*inner;
  float illumination=diffuseLight(uv);

  // 光学深度を少し増やすが、濃い煙の透過階調は残す。
  // 光学深度を高めつつ、陰のある部分を残して煙全体の濃淡を強くする。
  float depth=density*(.68+1.78*air)+floorFog*.45;
  float transmission=exp(-depth);
  // 煙の色はごく弱い暖色・寒色。虹や光漏れとは別の物理応答にする。
  vec3 neutral=mix(vec3(.87,.94,1.0),vec3(1.0,.955,.85),uR0.y);
  neutral=mix(vec3(.965),neutral,uColor*(.72+.28*uColor)*(1.0-.35*uSourceColor));
  float lit=.28+.35*sqrt(illumination)+.30*light;
  float internalShadow=(1.0-smoothstep(.26,.78,curl))*(.23+.17*air);
  lit*=1.0-internalShadow;
  float forwardScatter=pow(density,1.35)*(.12+.37*light)*(.38+.62*illumination);
  // 色光を画面へ加える代わりに、元の光の透過と煙内部の散乱を計算。
  float radiance=lit+forwardScatter;
  float excess=radiance-.98;
  // 上限に急な境界を作らず、光量が自然に頭打ちになるようにする。
  float softCeiling=radiance-.5*(excess+sqrt(excess*excess+.0025));
  vec3 scattered=neutral*softCeiling;
  vec3 outc=base*transmission+scattered*(1.0-transmission);
  gl_FragColor=vec4(clamp(outc,0.0,1.0),1.0);
}
`;
