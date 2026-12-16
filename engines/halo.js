'use strict';

// HALO — emulsion response, latent highlights and halation.
const HALO_FRAG = `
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
float lum(vec3 x){return dot(x,vec3(.2126,.7152,.0722));}
vec3 tex(vec2 uv){return texture2D(uTex,clamp(uv,0.0,1.0)).rgb;}
float highlight(vec2 uv,float threshold){
  float y=lum(tex(uv));
  return smoothstep(threshold-.085,threshold+.12,y)*pow(max(y,0.0),1.75);
}
// 明るさのみを円盤内の分散した地点で集める。少数の離れたRGBコピーは作らない。
float latentLight(vec2 uv,float radius,float threshold){
  vec2 r=radius*min(uResolution.x,uResolution.y)/uResolution;
  float sum=highlight(uv,threshold)*.8,weight=.8;
  for(int i=0;i<18;i++){
    float k=float(i)+.5;
    float d=sqrt(k/18.0);
    float a=k*2.39996323;
    float w=exp(-d*d*2.4);
    sum+=highlight(uv+r*d*vec2(cos(a),sin(a)),threshold)*w;
    weight+=w;
  }
  return sum/weight;
}
// 初期版の画面外からの露光を、輪郭のない緩い光束として再現する。
float exposureRay(vec2 p,vec2 source,float angle,float width,float falloff){
  vec2 v=p-source;float c=cos(angle),s=sin(angle);
  vec2 q=vec2(v.x*c+v.y*s,-v.x*s+v.y*c);
  float w=width+max(q.x,0.0)*.16;
  float cross=q.y/w;
  return exp(-cross*cross)*smoothstep(-.18,.10,q.x)*exp(-max(q.x,0.0)*falloff);
}
float grain(vec2 uv){
  vec2 p=fract(floor(uv*uResolution)*vec2(123.34,345.45)+uSeed*.071);
  p+=dot(p,p+34.345);return fract(p.x*p.y)-.5;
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

void main(){
  vec2 uv=vTexCoord;vec3 base=tex(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  // 初期版の色彩変換を回復し、光量と感光材の色応答を独立に調整する。
  float light=uLight*(.94+.43*pow(uLight,4.0));
  float air=uAtmosphere*(.91+.42*pow(uAtmosphere,5.0));
  float chemistry=sat(uColor*1.18);
  vec3 graded=clamp(sourceColorMix(base,filmResponse(base,chemistry)),0.0,1.0);

  float threshold=mix(.81,.51,uLight);
  float nearLight=latentLight(uv,mix(.004,.010,uH0.y),threshold);
  float midLight=latentLight(uv,mix(.014,.031,uH0.z)*(.84+.35*air),threshold-.040);
  float farLight=latentLight(uv,mix(.030,.065,uH1.w)*(.82+.32*air),threshold-.080);
  float local=highlight(uv,threshold);
  float surround=max(0.0,midLight-local*.40);
  float haloDepth=nearLight*.69+midLight*.94+farLight*.60;
  // 初期版の寒色・暖色の感光色を戻し、白い中心から色のある残光へつなげる。
  vec3 cool=mix(vec3(.56,.80,1.0),vec3(.72,.62,1.0),uH2.x);
  vec3 warm=mix(vec3(1.0,.70,.82),vec3(1.0,.84,.54),uH1.y);
  vec3 stock=mix(cool,warm,uH0.w);
  vec3 haloTint=mix(vec3(.99,.98,.96),stock,.25+.75*uColor);
  vec3 coreTint=mix(vec3(1.0),mix(uC2,vec3(1.0,.93,.78),.60),uColor*.40);
  vec3 exposure=coreTint*(nearLight*.74+local*.33)*light;
  exposure+=haloTint*(haloDepth*1.18+surround*.63)*light*(.66+.96*air);

  // 同じ色の残光が左・上・右から入る。PRISMの分離色帯とは別の露光現象。
  vec2 o0=vec2(-.13,mix(.10,.90,uH0.x));
  vec2 o1=vec2(mix(.12,.88,uH1.x),-.13);
  vec2 o2=vec2(1.13,mix(.08,.92,uH2.z));
  float r0=exposureRay(uv,o0,mix(-.30,.32,uH1.z),mix(.070,.154,uH0.w),mix(.57,1.50,uH2.y));
  float r1=exposureRay(uv,o1,mix(.95,1.65,uH2.x),mix(.060,.132,uH1.y),mix(.48,1.36,uH0.z));
  float r2=exposureRay(uv,o2,mix(2.78,3.46,uH2.w),mix(.058,.146,uH1.w),mix(.58,1.48,uH0.y));
  float rays=(r0*.76+r1*.63+r2*.60)*light*air;
  vec3 rayCol=mix(mix(vec3(.72,.92,1.0),vec3(1.0,.66,.86),uH2.z),vec3(1.0,.92,.62),uH2.w*.34);
  rayCol=mix(vec3(.98),rayCol,.22+.78*uColor);
  // 画面外の色光にも、元写真の明所に依存しない十分な露光量を持たせる。
  exposure+=rayCol*rays*(.62+.40*uColor);

  // 緩い感光漏れと強い光の白い芯。強度が上がっても階調は指数的に飽和する。
  vec2 q=uv-mix(o0,o2,step(.5,uR0.x));
  float leak=exp(-dot(q,q)/mix(.14,.38,uH0.z));
  exposure+=haloTint*leak*air*light*mix(.09,.36,uR0.w);
  // 露光値の上端だけを緩やかに圧縮し、空や明るい肌を真っ白にしない。
  exposure=exposure/(vec3(1.0)+exposure*.24);
  vec3 outc=vec3(1.0)-(vec3(1.0)-graded)*exp(-max(exposure,vec3(0.0)));
  float shoulder=1.0-exp(-(nearLight*.10+midLight*.15+farLight*.20)*light*(.75+.48*air));
  outc=mix(outc,vec3(1.0),shoulder*.54);
  outc+=vec3(grain(uv)*(.008+.014*uAtmosphere)*max(uLight,uColor));
  gl_FragColor=vec4(clamp(outc,0.0,1.0),1.0);
}
`;
