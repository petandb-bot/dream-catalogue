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
  return smoothstep(threshold-.12,threshold+.13,y)*pow(y,1.7);
}
// 近接するハイライトの光量だけを読む。元画像のRGBを混ぜ直さない。
float latentLight(vec2 uv,float radius,float threshold){
  vec2 r=radius*min(uResolution.x,uResolution.y)/uResolution;
  float s=highlight(uv,threshold)*.18;
  s+=(highlight(uv+r*vec2(1.,0.),threshold)+highlight(uv-r*vec2(1.,0.),threshold)
     +highlight(uv+r*vec2(0.,1.),threshold)+highlight(uv-r*vec2(0.,1.),threshold))*.115;
  s+=(highlight(uv+r*vec2(.70,.70),threshold)+highlight(uv-r*vec2(.70,.70),threshold)
     +highlight(uv+r*vec2(.70,-.70),threshold)+highlight(uv-r*vec2(.70,-.70),threshold))*.09;
  return s;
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
  // HALOだけが感光材の階調・色の変化を主役にする。
  float light=pow(uLight,1.10)*(1.0+.36*pow(uLight,5.0));
  float air=pow(uAtmosphere,1.22)*(1.0+.38*pow(uAtmosphere,6.0));
  float chemistry=min(1.0,uColor*mix(.80,1.10,uR0.y));
  vec3 graded=sourceColorMix(base,filmResponse(base,chemistry));
  graded=clamp(graded,0.0,1.0);

  float threshold=mix(.83,.48,uLight);
  float nearLight=latentLight(uv,mix(.004,.012,uH0.y),threshold);
  float midLight=latentLight(uv,mix(.015,.035,uH0.z)*(.72+.52*air),threshold-.045);
  float farLight=latentLight(uv,mix(.045,.100,uH1.w)*(.70+.65*air),threshold-.10);
  float local=highlight(uv,threshold);
  // 暗い部分へ伸びるハレーション: 光源の周囲の光量差が大きいほど強い。
  float surround=max(0.0,midLight-local*.40);
  float haloDepth=nearLight*.78+midLight*.65+farLight*.22;
  vec3 warm=mix(vec3(1.0,.42,.22),vec3(1.0,.62,.48),uH1.y);
  vec3 cool=mix(vec3(.54,.76,1.0),vec3(.83,.58,1.0),uH2.x);
  vec3 stock=mix(warm,cool,uH0.w);
  vec3 haloTint=mix(vec3(.99,.98,.96),stock,.24+.72*uColor);
  vec3 coreTint=mix(vec3(1.0),mix(uC2,vec3(1.0,.93,.78),.60),uColor*.48);
  vec3 exposure=coreTint*(nearLight*.65+local*.25)*light;
  exposure+=haloTint*(haloDepth*.78+surround*.40)*light*(.48+.72*air);

  // 画面外から入る感光漏れは一つの幅広い光。分光帯や煙の筋を作らない。
  float side=step(.5,uR0.x);
  vec2 origin=vec2(mix(-.13,1.13,side),mix(.10,.90,uH2.z));
  vec2 q=(uv-origin)*vec2(1.0,.83);
  float leak=exp(-dot(q,q)/mix(.15,.42,uH0.z));
  float leakStrength=mix(.06,.51,pow(uR0.w,1.75));
  exposure+=haloTint*leak*air*light*leakStrength;
  // 感光量のみを増やし、光の形や広がりは維持する。
  exposure*=1.18+.06*uLight;
  // 感光の飽和。光を段階的に白へ寄せるのではなく、残存階調に露光を加える。
  vec3 outc=vec3(1.0)-(vec3(1.0)-graded)*exp(-max(exposure,vec3(0.0)));
  outc+=vec3(grain(uv)*(.006+.010*uAtmosphere)*max(uLight,uColor));
  gl_FragColor=vec4(clamp(outc,0.0,1.0),1.0);
}
`;
