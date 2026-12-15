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
float smokeTrail(vec2 uv,vec2 origin,float width,float height,float wind,float phase){float rise=(origin.y-uv.y)/max(height,.06);float active=smoothstep(-.16,.10,rise)*(1.0-smoothstep(.78,1.37,rise));float drift=(fbm4(vec2(rise*.88,phase*4.1)+12.0)-.5)*width*1.08;float curl=sin(rise*6.0+phase*6.2831+fbm4(vec2(rise*1.4,phase*8.0))*2.2);float center=origin.x+wind*rise+curl*width*.32+drift;float w=width*(.52+max(rise,0.0)*1.05)*(.81+.19*sin(rise*6.0+phase*3.0));float xn=(uv.x-center)/max(abs(w),.014);vec2 p=vec2(xn*.62,rise*1.12);float macro=fbm4(p*.82+phase*19.0);float inner=fbm4(p*1.66+phase*31.0);float body=exp(-xn*xn*1.18)*active;// 密度のゆらぎを少し強め、蒸気の丸みや互いに重なる流れを見せる。
float billow=smoothstep(.15,.84,macro*.66+inner*.34);return body*(.30+.70*billow);}

void main(){
  vec2 uv=vTexCoord;vec3 base=texM(uv);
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
  float macro=fbm4(uv*.64+vec2(uSeed*.010,7.4));float inner=fbm4(uv*1.92+vec2(uSeed*.018,31.7));
  float curl=fbm4(rot2(uv-.5,(uR2.x-.5)*1.4)*vec2(.92,1.58)+vec2(22.0,uSeed*.014));
  float raw=(t0*1.12+t1*.98+t2*.86+t3*.62)*(.76+.40*macro);
  float hollow=smoothstep(.48,.93,fbm4(uv*1.18+vec2(44.0,uSeed*.012)));raw*=1.0-hollow*.39;
  float floorFog=blob(uv,vec2(mix(.16,.84,uR1.x),mix(.84,1.00,uR1.y)),vec2(mix(.24,.58,uR0.z),mix(.06,.14,uR1.z)),mix(-.30,.30,uR0.y));
  floorFog*=smoothstep(.20,.88,curl)*(.12+.36*air);
  // 煙の光学深度。下部の霧、細い流れ、互いに重なる煙を別々に保持。
  float richness=mix(.86,1.24,uR2.x);
  float density=(1.0-exp(-max(raw+floorFog*.54,0.0)*(1.05+2.35*air)*richness))*(.12+.88*uAtmosphere);
  density*=.84+.18*inner;
  float illumination=diffuseLight(uv,mix(.025,.052,uH1.w));

  // 光学深度を少し増やすが、濃い煙の透過階調は残す。
  float depth=density*(.51+1.57*air)+floorFog*.38;
  float transmission=exp(-depth);
  // 煙の色はごく弱い暖色・寒色。虹や光漏れとは別の物理応答にする。
  vec3 neutral=mix(vec3(.87,.94,1.0),vec3(1.0,.955,.85),uR0.y);
  neutral=mix(vec3(.965),neutral,uColor*(.72+.28*uColor)*(1.0-.35*uSourceColor));
  float lit=.27+.32*sqrt(illumination)+.27*light;
  float internalShadow=(1.0-smoothstep(.26,.78,curl))*(.18+.12*air);
  lit*=1.0-internalShadow;
  float forwardScatter=pow(density,1.35)*(.10+.29*light)*(.38+.62*illumination);
  // 色光を画面へ加える代わりに、元の光の透過と煙内部の散乱を計算。
  vec3 scattered=neutral*min(.98,lit+forwardScatter);
  vec3 outc=base*transmission+scattered*(1.0-transmission);
  gl_FragColor=vec4(clamp(outc,0.0,1.0),1.0);
}
`;
