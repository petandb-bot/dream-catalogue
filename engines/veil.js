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
  // REVEALごとに露光の関係そのものを選ぶ。画像上の条件分岐やマスクではない。
  float shadowFamily=1.0-smoothstep(.27,.36,uR0.w);
  float counterFamily=smoothstep(.62,.72,uR0.w);
  float crossedFamily=1.0-shadowFamily-counterFamily;
  // 同じシャドウでも暗部に潜む反射像と中間調の減光を分離する。
  float exposure=light*(counter*(.38+1.04*low)*balance-muted*.42)
    -air*muted*(.60+.72*meter)*mix(1.20,.74,reversal);
  float latent=smoothstep(.015,.22,y)*(1.0-smoothstep(.26,.72,y));
  exposure+=light*latent*(.26+.72*shade)*mix(.74,1.50,reversal);
  exposure-=air*high*shade*mix(.18,.60,reversal);
  // CROSS-LIGHT: 二つの見えない露光が反対方向から交差する。
  float crossedExposure=light*(shade0*(.48+1.04*low)-shade1*(.42+.78*high))
    +air*(shade0-shade1)*(.42+.48*middle)-air*high*.16;
  // COUNTER-IMAGE: 暗部の潜在露光が現れ、明るい階調が静かに引っ込む。
  float latentCenter=mix(.27,.48,uR2.y);
  float band=(y-latentCenter)/mix(.25,.37,uR2.z);
  float latentBand=exp(-band*band);
  float counterExposure=light*(.28+1.24*latentBand)*(.50+.76*(1.0-shade))
    -air*high*(.70+1.08*shade)-air*shade*.19;
  exposure=exposure*shadowFamily+crossedExposure*crossedFamily+counterExposure*counterFamily;
  // 単なる色被せではなく、各潜在露光の明暗の変化を大胆にする。
  // すでに強い潜在露光は滑らかに増幅を抑え、明暗の過反転を防ぐ。
  exposure*=1.0+.52/(1.0+.46*exposure*exposure);
  // 潜在像の暗部と明部の色をそれぞれ独立に現像。光の加算、煙、色膜は使用しない。
  vec3 shadowInk=mix(uC0,uC3,.46+.27*uR1.y);
  vec3 counterInk=mix(vec3(1.0)-shadowInk,vec3(.93,.82,.67),.42+.26*uH1.y);
  vec3 cool=shadowInk-vec3(lum(shadowInk));
  vec3 warm=counterInk-vec3(lum(counterInk));
  float shadowResponse=(.34+.66*low)*(.34+.66*shade);
  float lightResponse=(.30+.70*high)*(.43+.57*counter);
  vec3 shadowDye=cool*shadowResponse*2.75+warm*lightResponse*1.72;
  // 交差する光は相補色を持ち、元画像の明暗との掛け合わせで色が現れる。
  vec3 crossedDye=warm*shade0*(.55+.90*high)*2.30+cool*shade1*(.62+.88*low)*3.00;
  // 潜在印画では明部・暗部の色関係を逆にし、単一のフィルター色に固定しない。
  vec3 counterDye=warm*(.20+.80*low)*2.25+cool*(.16+.84*latentBand)*2.55;
  // 元写真の色によって潜在色の現れ方を連続的に選ぶ。色境界の一致を強制しない。
  vec3 opponent=normalize(cool-warm+vec3(.001,-.001,.002));
  float response=dot(base-vec3(y),opponent);
  float colorSignal=.5+.5*response/sqrt(response*response+.065);
  float midBand=(y-mix(.28,.65,uR0.y))/.29;
  vec3 echo=mix(warm,cool,colorSignal)*exp(-midBand*midBand);
  crossedDye+=echo*(.45+shade0*.65)*1.15;
  counterDye+=echo*(.46+counter*.60)*1.40;
  vec3 dye=(shadowDye*shadowFamily+crossedDye*crossedFamily+counterDye*counterFamily)
    *color*(.48+.85*air);
  dye*=1.0+.43/(1.0+.35*dot(dye,dye));
  vec3 corrected=latentExposure(base,vec3(exposure)+dye);
  // 暗部の銀塩的な階調: 輝度にだけ反応し、重いベタ塗りにならない。
  float toe=(.022+.090*uLight)*air*low*(.23+.77*counter)*mix(.68,1.38,reversal);
  toe*=1.0+counterFamily*.85;
  corrected=mix(corrected,mix(vec3(.38),shadowInk,.72*color),toe);
  // 見えない対向露光は明部をわずかに抑え、暗部だけに色のある光を残す。
  float shoulder=high*shade*air*(.04+.058*light+.19*counterFamily);
  corrected=mix(corrected,corrected*mix(vec3(.92),counterInk,.36*color),shoulder);
  // 明部の色だけを少し閉じ、暗部の色が潜在像として浮かぶ。
  float colorHold=1.0-(.32+.24*counterFamily)*color*high*shade*air;
  corrected=mix(vec3(lum(corrected)),corrected,colorHold);
  gl_FragColor=vec4(clamp(corrected,0.0,1.0),1.0);
}
`;
