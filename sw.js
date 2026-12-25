// PawnLife: bewaart de game op je telefoon. Met internet haalt hij altijd eerst de nieuwste versie op.
const CACHE='pawnlife-v1';
const CORE=['./','./index.html','./online.js','./peer.js','./manifest.webmanifest','./icon-180.png','./icon-192.png','./icon-512.png','./data.json','./regels.json','./profielen.json','./archief_index.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)).catch(()=>{}).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
const fresh=req=>{const u=new URL(req.url);u.searchParams.set('_cb',Date.now());return fetch(u.toString(),{cache:'no-store',credentials:'same-origin'})};
self.addEventListener('fetch',e=>{
  const req=e.request;if(req.method!=='GET')return;const url=new URL(req.url);
  if(url.origin!==location.origin)return; // PeerJS/verbinding gaat nooit via de cache
  if(url.pathname.endsWith('version.json')){e.respondWith(fresh(req).catch(()=>new Response('{}')));return}
  if(req.mode==='navigate'||/(\/|\.html)$/.test(url.pathname)){
    e.respondWith(fresh(req).then(r=>{if(r.ok){const cp=r.clone();caches.open(CACHE).then(c=>c.put('./index.html',cp))}return r}).catch(()=>caches.match('./index.html').then(r=>r||caches.match(req,{ignoreSearch:true}))));return}
  e.respondWith(fetch(req,{cache:'no-store'}).then(r=>{if(r.ok){const cp=r.clone();caches.open(CACHE).then(c=>c.put(req,cp))}return r}).catch(()=>caches.match(req,{ignoreSearch:true})));
});
