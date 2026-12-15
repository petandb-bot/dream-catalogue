'use strict';

// VEIL — broad subtractive film transmission and absorption.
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
vec3 tex(vec2 uv){return texture2D(uTex,uv).rgb;}
// 広い非周期勾配だけを使用し、隣り合う色に折り目や段差を作らない。
float veilRamp(vec2 uv,float angle,float offset,float width){
  vec2 axis=vec2(cos(angle),sin(angle));
  float x=dot(uv-.5,axis)+offset;
  return .5+.5*x/sqrt(x*x+width*width);
}
void main(){
  vec2 uv=vTexCoord;vec3 base=tex(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  float air=uAtmosphere*(1.0+.45*pow(uAtmosphere,5.0));
  float light=uLight*(1.0+.42*pow(uLight,5.0));
  float color=uColor*(1.0+.28*pow(uColor,5.0))*(1.0-.85*uSourceColor);
  float angle=uH0.x*6.2831853;
  float a=veilRamp(uv,angle,mix(-.25,.25,uH1.x),mix(.30,.60,uH0.z));
  float b=veilRamp(uv,angle+mix(1.20,2.50,uR1.x),mix(-.25,.25,uH2.x),mix(.34,.65,uR1.z));
  float thickness=(.08+.98*(a*.76+b*.24))*air;
  vec3 cool=mix(uC0,vec3(.47,.72,.96),.43);
  vec3 warm=mix(uC3,vec3(.96,.60,.69),.36);
  vec3 tint=mix(cool,warm,.10+.80*b);
  // 染料に浸した透明な膜。波長による吸収の差が、透過した写真へ色を残す。
  vec3 absorption=(vec3(1.0)-tint)*color;
  vec3 transmission=exp(-absorption*thickness*1.21);
  vec3 filtered=base*transmission;
  // 透過面の淡い反射。発光や煙を作らず、薄い色の膜を通した感触だけを与える。
  float reflection=(1.0-exp(-thickness))*(.04+.27*light)*(.62+.38*b);
  vec3 reflected=mix(vec3(.83,.84,.86),tint,.40+.40*uColor);
  vec3 result=mix(filtered,reflected,reflection);
  gl_FragColor=vec4(clamp(result,0.0,1.0),1.0);
}
`;
