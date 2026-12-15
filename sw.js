const CACHE='dream-catalogue-v0.2.9.2';
const PREFIX='dream-catalogue-';
const CORE=['./','./index.html','./style.css','./sketch.js','./engines/halo.js','./engines/prism.js','./engines/smoke.js','./engines/veil.js','./manifest.webmanifest','./icons/icon-180.png','./icons/icon-192.png','./icons/icon-512.png'];
const P5='https://cdn.jsdelivr.net/npm/p5@1.11.13/lib/p5.min.js';
const CORE_URLS=new Set(CORE.map(path=>new URL(path,self.registration.scope).href));
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting())));
// 他のアプリのキャッシュは削除しない。
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  const navigation=e.request.mode==='navigate'&&url.origin===self.location.origin&&
    CORE_URLS.has(url.origin+url.pathname);
  if(!navigation&&!CORE_URLS.has(url.href)&&url.href!==P5)return;
  e.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    // バージョン単位でHTMLとスクリプトを保持し、新旧の混在を防止する。
    const hit=await cache.match(e.request);
    if(hit)return hit;
    if(navigation){
      const shell=await cache.match('./index.html');
      if(shell)return shell;
    }
    const res=await fetch(e.request);
    // 404/500や失敗レスポンスを永続化しない。
    if(res.ok||url.href===P5&&res.type==='opaque'){
      try{await cache.put(e.request,res.clone());}catch(err){console.warn(err);}
    }
    return res;
  })().catch(()=>Response.error()));
});
