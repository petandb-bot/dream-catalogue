'use strict';

// PRISM — wavelength-separated projections and glass diffraction.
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
float opticalSource(vec2 uv,float t){
  float y=lum(tex(uv));return smoothstep(t-.09,t+.16,y)*pow(y,1.45);
}
vec2 rot(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c)*p;}
vec3 wavelength(float w){
  return .54+.46*cos(6.2831853*(w+vec3(.00,.67,.33)));
}
// 光量の像を波長ごとに分ける。RGBの異なる座標のコピーは行わない。
float dispersedLight(vec2 uv,vec2 axis,vec2 normal,float radius,float threshold){
  // 広い楕円の光学拡散。硬い白い窓などが投影像として読めるのを抑える。
  vec2 a=axis*radius,n=normal*radius*.72;
  return opticalSource(uv,threshold)*.12
    +(opticalSource(uv+a*.40,threshold)+opticalSource(uv-a*.40,threshold)
      +opticalSource(uv+n*.48,threshold)+opticalSource(uv-n*.48,threshold))*.08
    +(opticalSource(uv+a+n*.38,threshold)+opticalSource(uv-a-n*.38,threshold)
      +opticalSource(uv+a-n*.38,threshold)+opticalSource(uv-a+n*.38,threshold)
      +opticalSource(uv+n,threshold)+opticalSource(uv-n,threshold))*.06
    +(opticalSource(uv+a*.32+n*.83,threshold)+opticalSource(uv-a*.32-n*.83,threshold)
      +opticalSource(uv+a*.32-n*.83,threshold)+opticalSource(uv-a*.32+n*.83,threshold))*.05;
}
float lensFalloff(vec2 p,vec2 c,vec2 size,float angle){
  vec2 q=rot(p-c,angle)/size;return exp(-dot(q,q)*1.25);
}
float spectralRibbon(float x,float center,float width){
  float d=(x-center)/width;return exp(-d*d*.78);
}
void main(){
  vec2 uv=vTexCoord;vec3 base=tex(uv);
  if(max(max(uLight,uAtmosphere),uColor)<=0.0){gl_FragColor=vec4(base,1.0);return;}
  // 分光の距離・色域・投影の強度を、それぞれ別に調整する。
  float light=uLight*(.82+.58*pow(uLight,3.0));
  float air=uAtmosphere*(.65+.52*pow(uAtmosphere,2.0));
  float saturation=uColor*(.78+.22*uColor);
  vec2 sc=min(uResolution.x,uResolution.y)/uResolution;
  vec2 p=(uv-.5)/sc;
  float angle=uH0.x*6.2831853;
  vec2 axis=vec2(cos(angle),sin(angle));
  vec2 normal=vec2(-axis.y,axis.x);
  vec2 center=(vec2(mix(.16,.84,uH0.y),mix(.14,.86,uH1.y))-.5)/sc;
  vec2 q=vec2(dot(p-center,axis),dot(p-center,normal));
  float aperture=lensFalloff(p,center,vec2(mix(.42,.87,uH0.z),mix(.23,.52,uH1.w)),angle);
  float spread=mix(.018,.105,uLight)*(.68+.55*air);
  float t=mix(.77,.42,uLight);
  float pr=uR0.x;
  float diffraction=step(.34,pr)*(1.0-step(.67,pr));
  float caustic=1.0-step(.34,pr);
  float ghost=step(.67,pr);

  // 同じ光量から異なる波長に対応するずれを作る。写真の物体の形や色は移動させない。
  vec2 a=axis*sc;vec2 n=normal*sc;
  float softness=mix(.075,.13,uAtmosphere);
  vec2 anchor=center*sc+.5;
  float s0=dispersedLight(anchor+a*spread*1.20,a,n,softness,t);
  float s1=dispersedLight(anchor+a*spread*.38,a,n,softness,t);
  float s2=dispersedLight(anchor-a*spread*.46,a,n,softness,t);
  float s3=dispersedLight(anchor-a*spread*1.32,a,n,softness,t);
  // 光量を抽出してから分光像を描く。投影面に元写真の輪郭を残さない。
  vec2 projectedSize=vec2(mix(.16,.36,uH2.y),mix(.10,.23,uH0.z));
  float split=spread*1.65;
  float d0=(.025+.975*s0)*lensFalloff(p,center+axis*split*1.20,projectedSize,angle);
  float d1=(.025+.975*s1)*lensFalloff(p,center+axis*split*.38,projectedSize*1.12,angle);
  float d2=(.025+.975*s2)*lensFalloff(p,center-axis*split*.46,projectedSize*.91,angle);
  float d3=(.025+.975*s3)*lensFalloff(p,center-axis*split*1.32,projectedSize*1.22,angle);
  float phase=uR0.y;
  vec3 c0=mix(vec3(.92),wavelength(phase),saturation);
  vec3 c1=mix(vec3(.92),wavelength(phase+.24),saturation);
  vec3 c2=mix(vec3(.92),wavelength(phase+.48),saturation);
  vec3 c3=mix(vec3(.92),wavelength(phase+.72),saturation);
  // 光源近くでは虹の色チャンネルが分離し、暗い場所では投影が弱く残る。
  float srcGate=.16+.84*max(max(d0,d1),max(d2,d3));
  vec3 separated=(c0*d0+c1*d1+c2*d2+c3*d3)*aperture*(.18+.38*caustic);

  // 非周期の四つの波長帯。虹の幅・曲率は透明な光学素子ごとに変える。
  float curvature=mix(-.55,.55,uR0.z);
  float bend=q.y-curvature*q.x*q.x+sin(q.x*2.4+uR0.w*3.0)*.09;
  float ax=q.x+mix(-.13,.13,uH2.z);
  float ax2=(q.x-mix(-.22,.22,uH0.z))/.32;
  float across=exp(-ax*ax/mix(.10,.52,uH1.x))*(.48+.52*exp(-ax2*ax2));
  float distance=mix(.040,.105,uH2.x)*(.68+.54*air);
  float width=mix(.026,.072,uH1.z)*(.84+.28*air);
  vec3 bands=c0*spectralRibbon(bend,-distance*1.55,width*1.12)*( .35+.65*d0);
  bands+=c1*spectralRibbon(bend,-distance*.45,width*.85)*(.35+.65*d1);
  bands+=c2*spectralRibbon(bend,distance*.37,width*1.20)*(.35+.65*d2);
  bands+=c3*spectralRibbon(bend,distance*1.68,width*1.32)*(.35+.65*d3);
  bands*=across*(.30+1.05*diffraction+.21*caustic)*(.45+.55*srcGate);

  // ガラスの弧状の反射像。輪郭を描くのではなく、柔らかな光の強度としてのみ加える。
  vec2 lens=q-vec2(mix(-.16,.16,uH2.y),mix(-.1,.1,uH2.z));
  float r=length(lens*vec2(1.0,mix(.66,1.28,uH2.w)));
  float ring=mix(.24,.60,uH0.w);
  vec2 arcCenter=vec2(mix(-.26,.26,uH1.y),mix(-.26,.26,uH2.z));
  float gate=exp(-dot(lens-arcCenter,lens-arcCenter)/.30);
  vec3 arcs=c0*spectralRibbon(r,ring-.032,.032)+c1*spectralRibbon(r,ring,.03)+c2*spectralRibbon(r,ring+.046,.038);
  arcs*=gate*(.08+.83*ghost)*(.32+.68*srcGate);
  // 実画像の色を変えるフィルム処理は行わない。光学的な投影部分だけが色を持つ。
  vec3 energy=(separated+bands*.65+arcs*.59)*light*(.36+.75*air);
  // 分光帯の幅や位置は変えず、投影光のエネルギーを増やす。
  energy*=(1.22+.06*uLight)*(1.0-.24*uSourceColor);
  vec3 linear=base*base;
  vec3 result=linear+(vec3(1.0)-linear)*(vec3(1.0)-exp(-energy));
  gl_FragColor=vec4(sqrt(clamp(result,0.0,1.0)),1.0);
}
`;
