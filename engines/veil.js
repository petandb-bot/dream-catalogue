'use strict';

// VEIL — latent exposure and invisible shadows.
const VEIL_FRAG = `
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

float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 tex(vec2 uv){return texture2D(uTex,clamp(uv,0.0,1.0)).rgb;}
// 固定した4領域の明度を集約する。元写真の輪郭や位置を複製しない。
float meteredLight(vec2 anchor){
  vec2 r=vec2(.14,.13);
  return lum(tex(anchor))*.32
    +(lum(tex(anchor+vec2(r.x,0.)))+lum(tex(anchor-vec2(r.x,0.)))
      +lum(tex(anchor+vec2(0.,r.y)))+lum(tex(anchor-vec2(0.,r.y))))*.17;
}
float illuminationField(vec2 uv){
  float a=meteredLight(vec2(.23,.23)),b=meteredLight(vec2(.77,.23));
  float c=meteredLight(vec2(.23,.77)),d=meteredLight(vec2(.77,.77));
  // 一枚の連続面として測光: セル、閾値や区画は作らない。
  return mix(mix(a,b,uv.x),mix(c,d,uv.x),uv.y);
}
float invisibleShadow(vec2 p,vec2 origin,vec2 radii,float angle){
  vec2 q=p-origin;float c=cos(angle),s=sin(angle);
  q=vec2(c*q.x+s*q.y,-s*q.x+c*q.y)/radii;
  return exp(-dot(q,q)*1.12);
}
// 輝度に応じた露光補正。黒・白へ向かうほど連続的に飽和して階調を残す。
vec3 latentExposure(vec3 base,vec3 stops){
  vec3 gain=exp(stops);
  return base*gain/(vec3(1.0)+base*(gain-vec3(1.0)));
}
void main(){
  vec2 uv=vTexCoord;vec3 base=tex(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  float air=uAtmosphere*(1.0+.32*pow(uAtmosphere,4.0));
  float light=uLight*(1.0+.28*pow(uLight,4.0));
  float color=uColor*(1.0-.92*uSourceColor);
  float y=lum(base);
  float meter=illuminationField(uv);
  vec2 scale=min(uResolution.x,uResolution.y)/uResolution;
  vec2 p=(uv-.5)/scale;
  float angle=uH0.x*6.2831853;
  vec2 origin0=(vec2(mix(-.10,1.10,uH0.y),mix(-.12,1.12,uH1.x))-.5)/scale;
  vec2 origin1=(vec2(mix(-.15,1.15,uH2.x),mix(-.15,1.15,uH2.y))-.5)/scale;
  // 写っていない遮蔽物の、互いに重なるソフトシャドウ。線や面の境界は持たない。
  float shade0=invisibleShadow(p,origin0,vec2(mix(.46,.93,uH0.z),mix(.72,1.18,uH1.w)),angle);
  float shade1=invisibleShadow(p,origin1,vec2(mix(.50,.94,uR1.x),mix(.48,.95,uR1.z)),angle+mix(.8,2.2,uR0.z));
  float shade=1.0-exp(-shade0*1.24-shade1*.77);
  // 画面の明暗を再解釈する。明部にも暗部にも同じ色を均一に被せない。
  float low=1.0-smoothstep(.10,.68,y);
  float high=smoothstep(.27,.96,y);
  float middle=4.0*y*(1.0-y);
  float muted=shade*(.45+.55*middle);
  float counter=(1.0-shade)*(.52+.48*(1.0-meter));
  float balance=mix(.38,.88,uR0.x);
  // REVEALで影を沈める現像と、暗部に潜む対向露光の比率を変える。
  float reversal=smoothstep(.12,.88,uR2.x);
  // 同じシャドウでも暗部に潜む反射像と中間調の減光を分離する。
  float exposure=light*(counter*(.38+1.04*low)*balance-muted*.42)
    -air*muted*(.60+.72*meter)*mix(1.20,.74,reversal);
  float latent=smoothstep(.015,.22,y)*(1.0-smoothstep(.26,.72,y));
  exposure+=light*latent*(.26+.72*shade)*mix(.74,1.50,reversal);
  exposure-=air*high*shade*mix(.18,.60,reversal);
  // 潜在像の暗部と明部の色をそれぞれ独立に現像。光の加算、煙、色膜は使用しない。
  vec3 shadowInk=mix(uC0,uC3,.46+.27*uR1.y);
  vec3 counterInk=mix(vec3(1.0)-shadowInk,vec3(.93,.82,.67),.42+.26*uH1.y);
  vec3 cool=shadowInk-vec3(lum(shadowInk));
  vec3 warm=counterInk-vec3(lum(counterInk));
  float shadowResponse=(.34+.66*low)*(.34+.66*shade);
  float lightResponse=(.30+.70*high)*(.43+.57*counter);
  vec3 dye=(cool*shadowResponse*2.75+warm*lightResponse*1.72)*color*(.48+.85*air);
  vec3 corrected=latentExposure(base,vec3(exposure)+dye);
  // 暗部の銀塩的な階調: 輝度にだけ反応し、重いベタ塗りにならない。
  float toe=(.022+.090*uLight)*air*low*(.23+.77*counter)*mix(.68,1.38,reversal);
  corrected=mix(corrected,mix(vec3(.38),shadowInk,.72*color),toe);
  // 見えない対向露光は明部をわずかに抑え、暗部だけに色のある光を残す。
  float shoulder=high*shade*air*(.03+.045*light);
  corrected=mix(corrected,corrected*mix(vec3(.92),counterInk,.36*color),shoulder);
  // 明部の色だけを少し閉じ、暗部の色が潜在像として浮かぶ。
  float colorHold=1.0-.32*color*high*shade*air;
  corrected=mix(vec3(lum(corrected)),corrected,colorHold);
  gl_FragColor=vec4(clamp(corrected,0.0,1.0),1.0);
}
`;
