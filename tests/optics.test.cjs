// Run with: node --test tests/optics.test.cjs
// No browser or p5 dependency is needed for the CPU light-map regression checks.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

function load(raw) {
  const sandbox = {
    window: {},
    document: {createElement: () => ({
      getContext: () => ({drawImage(){},getImageData: () => ({data:raw})})
    })},
    createImage: (width,height) => ({
      width,height,pixels:new Uint8ClampedArray(width*height*4),loadPixels(){},updatePixels(){}
    })
  };
  const source = readFileSync(join(__dirname,'..','sketch.js'),'utf8');
  vm.runInNewContext(source + '\nwindow.test = {buildOptics,blurLight,encodeLight,APP,makeRecipe,shaderSourceFor};', sandbox);
  return sandbox.window.test;
}

function rgba(w,h,rgbaAt) {
  return Uint8ClampedArray.from({length:w*h*4}, (_,i) => rgbaAt(Math.floor(i/4)%w,Math.floor(i/(w*4)))[i%4]);
}
function pixel(atlas,x,y){
  const i=(y*atlas.width+x)*4;
  return Array.from(atlas.pixels.slice(i,i+4));
}

test('linear-light blur preserves constants even with radius larger than an image dimension',()=>{
  const {blurLight}=load();
  const source=new Float32Array(3*5*6);
  const expected=[.001,.15,.42,.75,0,1];
  for(let i=0;i<source.length;i++)source[i]=expected[i%6];
  const result=blurLight(source,3,5,10);
  for(let i=0;i<result.length;i++)assert.ok(Math.abs(result[i]-expected[i%6])<1e-6);
  assert.equal(source[0],Math.fround(.001));
});

test('a single highlight creates a symmetric, positive, smooth light distribution',()=>{
  const {blurLight}=load();
  const w=29,h=29,c=14,src=new Float32Array(w*h*6);
  src[(c*w+c)*6]=1;
  const result=blurLight(src,w,h,3);
  const sample=(x,y)=>result[(y*w+x)*6];
  assert.ok(sample(c,c)>sample(c+3,c));
  assert.ok(sample(c+3,c)>sample(c+7,c));
  for(let x=0;x<w;x++)assert.ok(Math.abs(sample(x,c)-sample(w-1-x,c))<1e-7);
  const energy=result.filter((_,i)=>i%6===0).reduce((a,b)=>a+b,0);
  assert.ok(Math.abs(energy-1)<1e-5);
});

test('uniform dark image has unchanged diffuse maps and no fake highlight',()=>{
  const w=7,h=11,raw=rgba(w,h,()=>[27,27,27,255]);
  const {buildOptics}=load(raw);
  const {image,width,height}=buildOptics({width:w,height:h,canvas:{}});
  assert.equal(width,w);assert.equal(height,h);assert.equal(image.width,2*w);assert.equal(image.height,2*h);
  for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++)
    assert.deepEqual(pixel(image,x,y),x<w?[27,27,27,255]:[0,0,0,255]);
});

test('light maps maintain the position and hue of image highlights',()=>{
  const w=80,h=60,raw=rgba(w,h,(x,y)=>x<20&&y<20?[255,110,30,255]:[0,0,0,255]);
  const {buildOptics}=load(raw);
  const {image}=buildOptics({width:w,height:h,canvas:{}});
  const nearHighlight=pixel(image,w+10,10),otherCorner=pixel(image,2*w-2,h-2);
  assert.ok(nearHighlight[0]>nearHighlight[1]&&nearHighlight[1]>nearHighlight[2]);
  assert.ok(nearHighlight[0]>100);
  assert.deepEqual(otherCorner,[0,0,0,255]);
  assert.ok(pixel(image,w+21,h+10)[0]>pixel(image,w+21,10)[0]);
});

test('working size stays bounded for high-resolution and portrait photos',()=>{
  const w=112,h=448,raw=rgba(w,h,()=>[75,80,85,255]);
  const {buildOptics}=load(raw);
  const result=buildOptics({width:2000,height:8000,canvas:{}});
  assert.equal(result.width,w);assert.equal(result.height,h);
  assert.equal(result.image.width,w*2);assert.equal(result.image.height,h*2);
  assert.deepEqual(pixel(result.image,0,0),[75,80,85,255]);
});

test('all four shaders have shared light map and resolution uniforms and distinct recipes',()=>{
  const {shaderSourceFor,makeRecipe,APP}=load();
  const modes=['HALO','VEIL','SMOKE','PRISM'];
  assert.equal(new Set(modes.map(shaderSourceFor)).size,4);
  for(const mode of modes){
    const shader=shaderSourceFor(mode);
    assert.match(shader,/uniform sampler2D uOptics;/);
    assert.match(shader,/uniform vec2 uOpticsSize;/);
    assert.match(shader,/uniform vec2 uResolution;/);
    assert.match(shader,/gl_FragColor/);
    const recipe=makeRecipe(mode);
    assert.equal(recipe.h0.length,4);
    assert.equal(recipe.c0.length,3);
  }
  assert.equal(APP.version,'0.2.10');
});


test('each engine samples the original photograph once at the unchanged destination UV',()=>{
  const {shaderSourceFor}=load();
  for(const mode of ['HALO','SMOKE','VEIL','PRISM']){
    const source=shaderSourceFor(mode);
    assert.equal((source.match(/texture2D\(\s*uTex\s*,/g)||[]).length,1,mode);
    assert.match(source,/texture2D\(uTex,clamp\(vTexCoord,0\.0,1\.0\)\)/);
    assert.match(source,/vec3 base=sourcePixel\(\);/);
    // Transformation of a derived light map is allowed only in the spectral engine.
    if(mode==='PRISM')assert.match(source,/mapSample\(uv[+-]d0/);
  }
});

test('the atlas environment light is a linear RGB mean, not a new external light source',()=>{
  const raw=rgba(7,9,()=>[128,128,128,255]);
  const {buildOptics}=load(raw);
  const {sceneLight}=buildOptics({width:7,height:9,canvas:{}});
  const expected=Math.pow((128/255+.055)/1.055,2.4);
  for(const c of sceneLight)assert.ok(Math.abs(c-expected)<1e-6);
});
