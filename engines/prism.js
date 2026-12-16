'use strict';

// PRISM — irregular refraction, diffraction and caustic light.
const PRISM_FRAG = `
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
float hash21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float noise2(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*f*(f*(f*6.0-15.0)+10.0);
  return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x),
    mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x),f.y);
}
float fbm(vec2 p){
  float v=0.0,a=.54;
  mat2 m=mat2(1.53,1.17,-1.17,1.53);
  for(int i=0;i<4;i++){v+=a*noise2(p);p=m*p+17.13;a*=.48;}
  return v;
}
vec2 rot2(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
// 初期版の3つの光学領域。画像短辺を基準にした柔らかな光の分布。
float opticalVolume(vec2 p,vec2 center,vec2 size,float angle){
  vec2 q=rot2(p-center,-angle)/size;
  return exp(-dot(q,q)*1.75);
}
vec3 wavelength(float t){
  vec3 spectrum=.54+.46*cos(6.2831853*(t+vec3(.00,.67,.33)));
  return pow(spectrum,vec3(2.10));
}
// 写真の光量だけを固定領域から読み、分光投影に使う。写真の輪郭は転写しない。
float opticalSource(vec2 uv){float y=lum(tex(uv));return pow(max(y,0.0),.90);}
float dispersedLight(vec2 anchor,vec2 scale,float radius){
  vec2 r=scale*radius;
  return opticalSource(anchor)*.24
    +(opticalSource(anchor+r*vec2(1.,0.))+opticalSource(anchor+r*vec2(-1.,0.))
      +opticalSource(anchor+r*vec2(0.,1.))+opticalSource(anchor+r*vec2(0.,-1.)))*.11
    +(opticalSource(anchor+r*vec2(.72,.72))+opticalSource(anchor+r*vec2(-.72,.72))
      +opticalSource(anchor+r*vec2(.72,-.72))+opticalSource(anchor+r*vec2(-.72,-.72)))*.08;
}
// 色帯を等間隔で並べず、曲がった光の薄片を独立に生成する。
float diffractionSheet(vec2 q,float phase,float width,float warp){
  float bend=.15*sin(q.x*3.4+phase)+.16*(fbm(q*2.1+phase)-.5)*warp;
  float cross=(q.y-bend)/width;
  return exp(-cross*cross)*(.43+.57*fbm(q*2.8+phase+16.7))*exp(-q.x*q.x/.52);
}
// 集光の不均一さをなだらかな密度変化で表現する。輪郭線・リングは生成しない。
float causticField(vec2 q,float phase){
  float n=fbm(q*3.2+phase);
  float ridge=(n-.52)/.115;
  return exp(-ridge*ridge)*(.25+.75*fbm(q*2.25+phase+23.0));
}
float obliqueLight(vec2 p,vec2 origin,float angle,float width,float phase){
  vec2 q=rot2(p-origin,-angle);
  float w=width+max(q.x,0.0)*.11;
  float bend=.10*(fbm(q*1.7+phase)-.5);
  float cross=(q.y-bend)/w;
  return exp(-cross*cross)*smoothstep(-.18,.12,q.x)*exp(-max(q.x,0.0)*.74);
}
// 初期PRISMにあった色調応答をこのエンジン内に保持する。
float bounded(float x){return clamp(x,0.0,1.0);}
vec3 prismHue(vec3 c,float a){
  float Y=dot(c,vec3(.299,.587,.114));
  float I=dot(c,vec3(.596,-.274,-.322));
  float Q=dot(c,vec3(.211,-.523,.312));
  float cs=cos(a),sn=sin(a);
  float I2=I*cs-Q*sn;
  float Q2=I*sn+Q*cs;
  return vec3(Y+.956*I2+.621*Q2,Y-.272*I2-.647*Q2,Y-1.106*I2+1.703*Q2);
}
vec3 prismSat(vec3 c,float amount){float y=lum(c);return mix(vec3(y),c,amount);}
vec3 prismColorResponse(vec3 base,float amount){
  vec3 c=clamp(base,0.0,1.0);
  float y=lum(c);
  float sh=1.0-smoothstep(.10,.58,y);
  float hi=smoothstep(.44,.96,y);
  float mid=bounded(1.0-sh-hi);
  float wsum=max(sh+mid+hi,.001);

  float aSh=(uH0.x-.5)*2.05;
  float aMid=(uH1.y-.5)*2.55;
  float aHi=(uH2.w-.5)*1.85;
  vec3 shC=prismHue(c,aSh);
  vec3 midC=prismHue(c,aMid);
  vec3 hiC=prismHue(c,aHi);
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
  float y2=bounded((yy-.5)*contrast+.5+(uH1.x-.5)*.08*amount);
  q*=max(y2,.008)/yy;
  float satAmt=mix(.74,1.62,uH2.z);
  q=prismSat(q,mix(1.0,satAmt,amount));
  return mix(base,clamp(q,0.0,1.22),bounded(amount));
}
vec3 prismSourceColor(vec3 base,vec3 graded){
  float keep=bounded(uSourceColor);
  keep=keep*keep*(3.0-2.0*keep);
  float yg=max(lum(graded),.001);
  float yb=max(lum(base),.018);
  vec3 sourceTone=clamp(base*(yg/yb),0.0,1.28);
  vec3 procChroma=graded-vec3(yg);
  vec3 srcChroma=sourceTone-vec3(lum(sourceTone));
  vec3 mixed=vec3(yg)+mix(procChroma,srcChroma,keep);
  return clamp(mixed,0.0,1.24);
}

void main(){
  vec2 uv=vTexCoord;vec3 base=tex(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  float light=uLight*(.92+.45*pow(uLight,3.0));
  float air=uAtmosphere*(.78+.40*pow(uAtmosphere,2.0));
  float color=uColor*(1.0-.70*uSourceColor);
  vec3 scene=prismSourceColor(base,prismColorResponse(base,uColor*.96));
  scene=clamp(scene,0.0,1.0);
  vec2 scale=min(uResolution.x,uResolution.y)/uResolution;
  vec2 p=(uv-.5)/scale;
  // 初期版と同じく、互いに角度の違う3つの屈折光領域を重ねる。
  float a0=mix(-2.65,2.65,uH0.x);
  float a1=a0+mix(.62,1.46,uH1.x);
  float a2=a0-mix(.54,1.24,uH2.x);
  vec2 c0=vec2(mix(.08,.92,uH0.y),mix(.10,.90,uH1.y));
  vec2 c1=vec2(mix(.08,.92,uH2.y),mix(.12,.88,uH0.w));
  vec2 c2=vec2(mix(.10,.90,uH1.z),mix(.10,.90,uH2.w));
  vec2 p0=(c0-.5)/scale,p1=(c1-.5)/scale,p2=(c2-.5)/scale;
  float z0=opticalVolume(p,p0,vec2(mix(.25,.55,uH0.z),mix(.15,.38,uH1.w)),a0);
  float z1=opticalVolume(p,p1,vec2(mix(.22,.48,uH1.x),mix(.14,.35,uH2.z)),a1);
  float z2=opticalVolume(p,p2,vec2(mix(.19,.43,uH2.x),mix(.13,.32,uH0.y)),a2);
  vec2 q0=rot2(p-p0,-a0),q1=rot2(p-p1,-a1),q2=rot2(p-p2,-a2);
  float n0=fbm(q0*1.72+vec2(uSeed*.013,7.0));
  float n1=fbm(q1*2.16+vec2(17.0,uSeed*.017));
  float n2=fbm(q2*1.94+vec2(31.0,uSeed*.019));
  float spread=mix(.05,.14,uLight);
  float l0=dispersedLight(c0+vec2(cos(a0),sin(a0))*scale*spread,scale,.11);
  float l1=dispersedLight(c1-vec2(cos(a1),sin(a1))*scale*spread,scale,.12);
  float l2=dispersedLight(c2+vec2(cos(a2),sin(a2))*scale*spread,scale,.10);
  vec3 t0=mix(vec3(.94),mix(wavelength(uH0.w+n0*.36),uC1,.07),pow(uColor,.72));
  vec3 t1=mix(vec3(.94),mix(wavelength(uH1.w+.39+n1*.32),uC3,.06),pow(uColor,.72));
  vec3 t2=mix(vec3(.94),mix(wavelength(uH2.z+.72+n2*.38),uC2,.07),pow(uColor,.72));
  // 被写体の元の色を空間的にずらさず、屈折光の色による透過の差を局所的に作る。
  vec3 chroma=(t0-vec3(lum(t0)))*z0+(t1-vec3(lum(t1)))*z1+(t2-vec3(lum(t2)))*z2;
  vec3 gain=exp(chroma*color*(.91+.81*air));
  vec3 filtered=scene*gain/(vec3(1.0)+scene*(gain-vec3(1.0)));
  float f0=diffractionSheet(q0,uH1.z*6.28,.041+.036*uH0.w,1.0)*z0;
  float f1=diffractionSheet(q1,uH2.w*6.28,.037+.031*uH2.z,.8)*z1;
  float f2=diffractionSheet(q2,uH0.y*6.28,.046+.044*uH1.y,1.3)*z2;
  float k0=causticField(q0,uSeed*.021)*z0;
  float k1=causticField(q1,17.0+uSeed*.018)*z1;
  float k2=causticField(q2,31.0+uSeed*.015)*z2;
  // 光の集まり方の異なるレシピ。いずれもリングや規則的な虹の帯にはしない。
  float family=uR0.x;
  float sheetWeight=mix(.64,1.28,smoothstep(.12,.65,family));
  float causticWeight=mix(1.40,.70,smoothstep(.22,.82,family));
  vec3 energy=t0*(.23+.78*l0)*(z0*.16+f0*1.83*sheetWeight+k0*1.79*causticWeight);
  energy+=t1*(.23+.78*l1)*(z1*.14+f1*1.64*sheetWeight+k1*1.63*causticWeight);
  energy+=t2*(.23+.78*l2)*(z2*.13+f2*1.39*sheetWeight+k2*1.50*causticWeight);
  // 画面外の光が斜めから差す。細い線を並べず、角度・色・幅の違う淡い投影光を使う。
  float side=step(.5,uH2.z);
  vec2 source=(vec2(mix(-.16,1.16,side),mix(.06,.94,uH0.x))-.5)/scale;
  vec2 aim=-source+vec2(mix(-.14,.14,uR0.y),mix(-.14,.14,uR0.z));
  float angle=atan(aim.y,aim.x);
  float ray0=obliqueLight(p,source,angle+mix(-.26,.12,uH1.x),mix(.065,.14,uH0.w),uSeed*.031);
  float ray1=obliqueLight(p,source,angle+mix(.20,.55,uH2.x),mix(.04,.09,uH1.y),uSeed*.017+6.0);
  energy+=(t0*ray0*.34+t2*ray1*.19)*(.55+.45*max(max(l0,l1),l2))*air;
  float hi=smoothstep(.42,.88,lum(base));
  energy+=(t0*z0+t1*z1+t2*z2)*hi*.18;
  energy*=light*(.48+.70*air)*(1.0-.18*uSourceColor);
  // 曝光は緩やかに飽和させ、既存の写真の階調を保持する。
  vec3 result=vec3(1.0)-(vec3(1.0)-filtered)*exp(-max(energy,vec3(0.0)));
  gl_FragColor=vec4(clamp(result,0.0,1.0),1.0);
}
`;
