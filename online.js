/* PawnLife online: de host-telefoon draait het spel, friends sluiten aan met een kamercode.
   Opslag: de gedeelde db van dit artifact.
     rooms/CODE                {host, state:'lobby'|'play'|'done', ts}
     rooms/CODE/seats/UID      {name, animal, t}           (elke speler schrijft zijn eigen stoel)
     rooms/CODE/pub/s          {s:'json'|z:'gzip+base64', ts}  (host schrijft de hele spelstand)
     rooms/CODE/cmd/UID        {pid, val, type, i, n}      (speler stuurt zijn keuze naar de host)  */
'use strict';
const ON={mode:null,code:'',uid:null,db:null,seats:{},unsubs:[],pend:{},prompt:null,pid:0,last:'',lastTs:0,writing:false,n:0,shown:0,busy:{},cmdSeen:{},hostSeats:[],myName:'',myAnimal:''};
const _fxAt=fxAt,_showBanner=showBanner,_floatTxt=floatTxt,_ask=ask,_menu=menu,_waitRoll=waitRoll,_useItem=useItem,_startGame=startGame,_loadGame=loadGame;
const q$=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PEER=/github\.io$/.test(location.hostname)||/[?&](peer=1|mock=p2p)/.test(location.search);
const GZ=PEER?8000:150000;
const fm=e=>esc((e&&(e.friendly||e.message||e.code))||e);
async function useCap(n){try{if(/mock=1/.test(location.search)&&parent.__mockUse)return await parent.__mockUse(n,window.name);return await window.claude.use(n)}catch(e){return null}}
const roomRef=c=>ON.db.doc('rooms/'+c);
const seatsCol=c=>ON.db.collection('rooms/'+c+'/seats');
const stateRef=c=>ON.db.doc('rooms/'+c+'/pub/s');
const cmdCol=c=>ON.db.collection('rooms/'+c+'/cmd');
function stopAll(){ON.unsubs.forEach(f=>{try{f()}catch(e){}});ON.unsubs=[]}
const sleep2=ms=>new Promise(r=>setTimeout(r,ms));

/* ---------- gzip helpers (alleen als de stand te groot wordt) ---------- */
async function gz(str){const cs=new CompressionStream('gzip');const w=cs.writable.getWriter();w.write(new TextEncoder().encode(str));w.close();const buf=new Uint8Array(await new Response(cs.readable).arrayBuffer());let b='';for(let i=0;i<buf.length;i+=8192)b+=String.fromCharCode.apply(null,buf.subarray(i,i+8192));return btoa(b)}
async function ungz(b64){const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);const ds=new DecompressionStream('gzip');const w=ds.writable.getWriter();w.write(u);w.close();return new TextDecoder().decode(await new Response(ds.readable).arrayBuffer())}

/* ---------- UI in het startscherm ---------- */
const box=document.createElement('div');box.id='onl';
box.innerHTML=`<style>
#onl{margin:10px 0;padding:10px;border:3px solid #6ad7ff;background:#0d2433;color:#fff;border-radius:6px;text-align:left}
#onl h3{margin:0 0 6px;font-size:22px;color:#6ad7ff}#onl .r{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0}
#onl input,#onl select{font:inherit;font-size:19px;padding:6px;background:#fff;color:#000;border:2px solid #000;width:100%;box-sizing:border-box;margin:3px 0}
#onl .code{font-size:44px;letter-spacing:8px;color:#ffd23f;text-align:center;text-shadow:0 3px 0 #000}
#onl .seat{padding:4px 8px;margin:3px 0;background:#173a52;border-left:6px solid #6ad7ff;font-size:19px}
#onl small{display:block;font-size:16px;opacity:.9;margin:4px 0}
</style><h3>🌐 Online with friends</h3>
<div id="onS"><small>Loading online...</small></div>
<div id="onA" style="display:none"><div class="r"><button class="btn go" id="onHost">🏠 Create a room (you are the host)</button><button class="btn" id="onJoin">🔑 Join a room</button><button class="btn" id="onBack" style="display:none"></button></div></div>
<div id="onH" style="display:none"><small>Room code (give this to your friends):</small><div class="code" id="onCode"></div>
<small>Friends open <b>the same link</b>, tap “Join a room” and type the code. Then you will see them below. You stay the host: keep this screen open and your screen on while playing.</small>
<div id="onSeats"><small>Nobody has joined yet...</small></div><small>Then tap START below. Whoever joins gets the next player rows (the rest stay bots).</small></div>
<div id="onJ" style="display:none"><small>Room code of the host:</small><input id="jCode" maxlength="4" placeholder="ABCD" autocapitalize="characters"><small>Your name:</small><input id="jName" maxlength="20" placeholder="Name"><small>Your pawn:</small><select id="jAni"></select><div class="r"><button class="btn go" id="jGo">✅ Join</button><button class="btn red" id="jX">Cancel</button></div><div id="jMsg"><small></small></div></div>`;
q$('#startBtn').parentNode.insertBefore(box,q$('#startBtn'));
const O=id=>document.getElementById(id);
const oshow=(id,v)=>{O(id).style.display=v?'':'none'};
function msg(t){O('onS').innerHTML=`<small>${t}</small>`}
function renderSeats(){const ids=Object.keys(ON.seats);O('onSeats').innerHTML=ids.length?ids.map(u=>`<div class="seat">${u===ON.uid?'👑 ':'📱 '}${esc(ON.seats[u].name)}${u===ON.uid?' (you, host)':''}</div>`).join(''):'<small>Nobody has joined yet...</small>'}

/* ---------- starten ---------- */
(async()=>{
  if(PEER){ON.p2p=makeP2PDb();ON.db=ON.p2p.db;try{ON.uid=localStorage.getItem('pl_uid');if(!ON.uid){ON.uid='u'+Math.random().toString(36).slice(2,12);localStorage.setItem('pl_uid',ON.uid)}}catch(e){ON.uid='u'+Math.random().toString(36).slice(2,12)}}
  if(PEER&&/mock=p2p/.test(location.search))ON.uid=window.name;
  if(!PEER){ON.db=await useCap('db');const us=await useCap('user');try{ON.uid=us?await us.id():null}catch(e){ON.uid=null}}
  if(!ON.db||!ON.uid){msg('Online play only works if you are logged in to claude.ai in the Claude app and the creator has added you as a <b>Contributor</b>.');return}
  msg('');oshow('onA',1);
  try{const s=JSON.parse(localStorage.getItem('pl_online')||'null');if(s&&s.code){const b=O('onBack');b.style.display='';b.textContent='↩️ Back to room '+s.code;b.onclick=()=>joinRoom(s.code,s.name,s.animal)}}catch(e){}
})();

const ALF='ABCDEFGHJKLMNPQRSTUVWXYZ';
O('onHost').onclick=async()=>{
  try{let code='';
    for(let k=0;k<8;k++){const c=[...Array(4)].map(()=>ALF[Math.random()*ALF.length|0]).join('');
      if(PEER){try{await ON.p2p.host(c);code=c;break}catch(e){if(e.message==='unavailable-id')continue;throw e}}
      else{const s=await roomRef(c).get();if(!s.exists){code=c;break}}}
    if(!code){msg('No free room code found, try again.');return}
    await roomRef(code).set({host:ON.uid,state:'lobby',ts:Date.now()});
    ON.mode='host';ON.code=code;ON.seats={};try{localStorage.setItem('pl_online_host',code)}catch(e){}
    oshow('onA',0);oshow('onH',1);O('onCode').textContent=code;watchSeats();
  }catch(e){msg('Creating room failed: '+fm(e)+(PEER?'':'. Do you have write access (Contributor)?'))}
};
function watchSeats(){ON.unsubs.push(seatsCol(ON.code).onSnapshot(sn=>{ON.seats={};sn.docs.forEach(d=>{if(d.id!==ON.uid)ON.seats[d.id]=d.data()});renderSeats()},()=>{}))}
O('onJoin').onclick=()=>{oshow('onA',0);oshow('onJ',1);O('jAni').innerHTML=q$('#an1')?q$('#an1').innerHTML:'';try{O('jName').value=localStorage.getItem('pl_online_name')||'';const a=localStorage.getItem('pl_online_ani');if(a)O('jAni').value=a}catch(e){}};
O('jX').onclick=()=>{oshow('onJ',0);oshow('onA',1)};
O('jGo').onclick=()=>{const c=O('jCode').value.trim().toUpperCase(),n=O('jName').value.trim()||'Speler';try{localStorage.setItem('pl_online_name',n);localStorage.setItem('pl_online_ani',O('jAni').value)}catch(e){}if(c.length!==4){O('jMsg').innerHTML='<small>The code has 4 letters.</small>';return}joinRoom(c,n,O('jAni').value)};

/* ---------- speler: meedoen en meekijken ---------- */
async function joinRoom(code,name,animal){
  const jm=t=>{O('jMsg').innerHTML=`<small>${t}</small>`;if(O('onJ').style.display==='none')msg(t)};
  try{
    jm('Connecting to room '+code+'...');if(PEER)await ON.p2p.join(code);
    const r=await roomRef(code).get();if(!r.exists){jm('Room '+code+' does not exist. Is the code right?');return}
    ON.mode='client';ON.code=code;ON.myName=name;ON.myAnimal=animal;stopAll();
    await seatsCol(code).doc(ON.uid).set({name,animal,t:Date.now()});
    try{localStorage.setItem('pl_online',JSON.stringify({code,name,animal}))}catch(e){}
    jm('✅ You are in room '+code+'. Waiting for the host to start the game...');ac();
    ON.unsubs.push(stateRef(code).onSnapshot(async sn=>{if(!sn.exists)return;try{const d=sn.data();const str=d.z?await ungz(d.s):d.s;clientApply(JSON.parse(str),d.ts)}catch(e){console.error(e)}},e=>jm('Connection lost: '+esc(e.code||''))));
  }catch(e){jm('Joining failed: '+fm(e)+(PEER?'':'<br>Ask the creator to add you as a <b>Contributor</b> to this artifact.'))}
}
function recFx(o){if(ON.mode!=='host')return;ON.fx=ON.fx||[];o.n=(ON.fxN=(ON.fxN||0)+1);ON.fx.push(o);if(ON.fx.length>24)ON.fx.shift()}
fxAt=function(p,k){try{recFx({k,pid:P.indexOf(p)})}catch(e){}return _fxAt(p,k)};
showBanner=function(t,c){try{recFx({b:t,c})}catch(e){}return _showBanner(t,c)};
floatTxt=function(p,s,c){try{recFx({f:s,c,pid:P.indexOf(p)})}catch(e){}return _floatTxt(p,s,c)};
function playFx(list){if(!list)return;if(!ON.fxInit){ON.fxInit=1;ON.fxSeen=list.length?list[list.length-1].n:0;return}
  list.forEach(e=>{if(e.n<=ON.fxSeen)return;ON.fxSeen=e.n;const p=P[e.pid];try{if(e.k&&p&&p.d)_fxAt(p,e.k);else if(e.b)_showBanner(e.b,e.c);else if(e.f&&p&&p.d)floaters.push({x:p.d.x,y:p.d.y,s:e.f,c:e.c||'#fff',t0:gT})}catch(x){}})}
function sendCmd(c){ON.n++;const o=Object.assign({n:ON.n,t:Date.now()},c);ON.chain=(ON.chain||Promise.resolve()).then(()=>cmdCol(ON.code).doc(ON.uid).set(o)).catch(e=>console.error(e))}

let cInit=false;
function clientApply(o,ts){
  ON.lastTs=ts||Date.now();
  if(!cInit){cInit=true;
    useItem=function(p,i){if(ON.rollPid)sendCmd({type:'item',i,pid:ON.rollPid})};
    q$('#upBtn').onclick=()=>{if(ON.rollPid)sendCmd({type:'up',pid:ON.rollPid})};q$('#shBtn').onclick=()=>{if(ON.rollPid)sendCmd({type:'shop',pid:ON.rollPid})};
    q$('#setup').style.display='none';started=true;ac();
    const b=document.createElement('div');b.id='onInd';b.style.cssText='position:fixed;left:6px;bottom:6px;z-index:30;font:16px monospace;background:#000c;color:#fff;padding:3px 8px;border:2px solid #6ad7ff';document.body.appendChild(b);
    setInterval(()=>{const age=(Date.now()-ON.lastTs)/1000;b.textContent=(age>25?'🔴 Host is not responding ('+Math.round(age)+'s)':'🟢 Online · room '+ON.code)},1000);
    setInterval(clientTween,33);
  }
  const old=P;startDag=o.startDag;MODE=o.MODE;cur=o.cur;round=o.round;MAXR=o.MAXR;jackpot=o.jackpot;cones=o.cones||{};works=o.works||null;planOwner=o.planOwner||{};mines=o.mines||{};traps=o.traps||{};zoneLvl=o.zoneLvl||{};spaceBank=o.spaceBank;eigOwner=o.eigOwner||{};zoneOwner=o.zoneOwner||{};genOwner=o.genOwner||{};genStock=o.genStock||{};avatarOwner=o.avatarOwner||{};intBank=o.intBank;extBank=o.extBank;spawns=o.spawns||{};golems=o.golems||[];weer=WEERS[o.weer]||WEERS[0];
  if(o.NDICE!==NDICE){NDICE=o.NDICE;buildDice()}
  P=o.P.map((np,i)=>{const op=old[i];np.td=np.d;if(op&&op.name===np.name){np.d=op.d;np.moving=op.moving}else{np.d=Object.assign({},np.td);np.moving=false}if(!np.wp)np.wp=[];if(!np.weapons)np.weapons=[];if(!np.items)np.items=[];if(!np.rpi)np.rpi={};return np});
  focus=P[o.focus]||P[cur];over=!!o.over;playFx(o.fx);
  logs.length=0;(o.logs||[]).forEach(x=>logs.push(x));q$('#logbox').innerHTML=logs.map(x=>`<div>${x}</div>`).join('');
  const mine=o.prompt&&o.prompt.uid===ON.uid;
  if(!mine)q$('#status').innerHTML=o.status||'';
  clientPrompt((o.prompt&&o.prompt.uid===ON.uid)?o.prompt:((o.pre||[]).find(x=>x.uid===ON.uid)||o.prompt));updateCards();
  if(over&&o.fin&&!ON.finShown){ON.finShown=1;q$('#modal').innerHTML=o.fin;q$('#over').style.display='flex'}
}
function clientPrompt(pr){
  const mine=pr&&pr.uid===ON.uid,b=q$('#rollBtn');
  if(!mine){if(ON.shown){ON.shown=0;hide()}if(ON.rollPid){ON.rollPid=0;canUse=false;b.disabled=true;q$('#upBtn').style.display='none';q$('#shBtn').style.display='none'}return}
  if(ON.shown===pr.id)return;ON.shown=pr.id;
  if(pr.kind==='roll'){ON.rollPid=pr.id;canUse=true;b.disabled=false;b.textContent='🎲 ROLL';const me=P.find(p=>p.remote===ON.uid);if(me)renderHotbar(me);q$('#upBtn').style.display=pr.pre?'none':'';q$('#shBtn').style.display=pr.pre?'none':'';say(pr.pre?`<b>${esc(ON.myName)}</b>, your turn is coming up in this wave!<br>Tap ROLL when you are ready.`:`<b>${esc(ON.myName)}</b>, it's you!<br>ROLL or use an item.`);
    b.onclick=()=>{b.disabled=true;canUse=false;ON.rollPid=0;q$('#upBtn').style.display='none';q$('#shBtn').style.display='none';sendCmd({pid:pr.id,val:0})};try{beep(660,.12)}catch(e){};return}
  const pid=pr.id,f=pr.kind==='ask'?_ask(pr.title,pr.text,pr.labels):_menu(pr.title,pr.text,pr.labels);
  f.then(v=>{if(ON.shown===pid){sendCmd({pid,val:v})}})
}
function clientTween(){const dt=.033;P.forEach(p=>{const t=p.td,d=p.d;if(!t||!d)return;const dx=t.x-d.x,dy=t.y-d.y,dist=Math.hypot(dx,dy);if(dist>30){d.x=t.x;d.y=t.y;p.moving=false;d.hop=t.hop||0;return}if(dist<.04){d.x=t.x;d.y=t.y;p.moving=false;d.hop=0;return}const st=Math.min(dist,9*dt);d.x+=dx/dist*st;d.y+=dy/dist*st;p.moving=true;d.hop=Math.abs(Math.sin(performance.now()/90))*9})}

/* ---------- host: prompts naar de telefoon van een vriend sturen ---------- */
function remotePrompt(p,kind,title,text,labels){
  return new Promise(res=>{
    const pr={id:++ON.pid,uid:p.remote,kind,title,text,labels,pi:P.indexOf(p)};
    const e={res,pr,prev:ON.prompt,p};ON.pend[pr.id]=e;ON.prompt=pr;
    e.t=setTimeout(()=>{p.afkN=(p.afkN||0)+1;log(`⏱️ ${p.name} is not responding: chosen automatically`);if(p.afkN>=2){p.human=false;p.afk=true;p.remote=null;log(`🤖 ${p.name} is gone: a bot takes over`)}pdone(pr.id,kind==='roll'?undefined:(kind==='menu'?-1:labels.length-1))},90000);
    try{say(`📱 Waiting for <b style="color:${p.color}">${esc(p.name)}</b>...`)}catch(e2){}
    publish(true);
  });
}
function pdone(id,val){const e=ON.pend[id];if(!e)return;clearTimeout(e.t);delete ON.pend[id];ON.prompt=e.prev&&ON.pend[e.prev.id]?e.prev:null;publish(true);e.res(val)}
ask=function(title,text,labels){const p=P[cur];if(p&&p.remote&&ON.mode==='host')return remotePrompt(p,'ask',title,text,labels);return _ask(title,text,labels)};
menu=function(title,text,opts){const p=P[cur];if(p&&p.remote&&ON.mode==='host')return remotePrompt(p,'menu',title,text,opts.map(o=>({l:o.l,dis:!!o.dis})));return _menu(title,text,opts)};
waitRoll=function(p){if(p.remote&&ON.mode==='host'){const r=remotePrompt(p,'roll','','',[]);return r.then(()=>{p.afkN=p.afkN||0})}return _waitRoll(p)};
/* de menu-opties van een vriend komen als {l,dis}; _menu verwacht hetzelfde, dus dat klopt */

function onCmds(sn){
  sn.docChanges().forEach(ch=>{if(ch.type==='removed')return;const uid=ch.doc.id,c=ch.doc.data();if(!c)return;if(ON.cmdSeen[uid]===c.n)return;ON.cmdSeen[uid]=c.n;
    if(c.type==='item'||c.type==='up'||c.type==='shop'){const e=Object.values(ON.pend).find(x=>x.pr.uid===uid&&x.pr.kind==='roll'&&x.pr.id===c.pid);if(!e||ON.busy[uid])return;ON.busy[uid]=1;const p=e.p;canUse=true;
      Promise.resolve().then(()=>c.type==='up'?upgradeMenu(p):c.type==='shop'?shopHub(p):_useItem(p,c.i)).catch(x=>console.error(x)).finally(()=>{canUse=false;ON.busy[uid]=0;publish(true)});return}
    {const pe=ON.pre&&ON.pre[c.pid];if(pe&&pe.pr.uid===uid){delete ON.pre[c.pid];pe.p.afkN=0;pe.res(true);publish(true);return}}
    const e=ON.pend[c.pid];if(e&&e.pr.uid===uid){e.p.afkN=0;pdone(c.pid,e.pr.kind==='roll'?undefined:c.val)}});
}

/* ---------- host: de spelstand publiceren ---------- */
function buildState(){
  return{v:1,startDag,MODE,cur,round,MAXR,jackpot,cones,works,planOwner,mines,traps,zoneLvl,spaceBank,eigOwner,zoneOwner,genOwner,genStock,avatarOwner,intBank,extBank,spawns,golems,weer:WEERS.indexOf(weer),NDICE,over,focus:P.indexOf(focus),logs:logs.slice(),fx:(ON.fx||[]).slice(),status:q$('#status').innerHTML,
    pre:Object.values(ON.pre||{}).map(x=>({id:x.pr.id,uid:x.pr.uid,kind:'roll',pre:1,title:'',text:'',labels:[]})),
    prompt:ON.prompt?{id:ON.prompt.id,uid:ON.prompt.uid,kind:ON.prompt.kind,title:ON.prompt.title,text:ON.prompt.text,labels:ON.prompt.labels}:null,
    fin:over&&q$('#over').style.display==='flex'?q$('#modal').innerHTML:'',P}
}
let pubTimer=0,pubForce=false;
function publish(force){if(ON.mode!=='host'||!started)return;if(force)pubForce=true;if(!pubTimer)pubTimer=setTimeout(async()=>{pubTimer=0;await doPublish()},force?30:(PEER?700:450))}
async function doPublish(){
  if(ON.writing||ON.mode!=='host'||!started)return;
  let str;try{str=JSON.stringify(buildState())}catch(e){console.error(e);return}
  const keep=Date.now()-ON.lastTs>8000;if(str===ON.last&&!keep&&!pubForce)return;pubForce=false;
  ON.writing=true;
  try{let doc;if(str.length>GZ)doc={z:1,s:await gz(str),ts:Date.now()};else doc={s:str,ts:Date.now()};await stateRef(ON.code).set(doc);ON.last=str;ON.lastTs=Date.now();ON.size=str.length}catch(e){console.error('publish',e)}
  ON.writing=false;
}

/* ---------- host: spel starten met de friends erin ---------- */
startGame=function(){
  if(ON.mode!=='host')return _startGame();
  const uids=Object.keys(ON.seats);ON.hostSeats=uids;
  q$('#on0').checked=true;q$('#ty0').value='1';
  let need=1+uids.length;const rows=[];for(let i=0;i<70;i++)if(q$('#on'+i)&&q$('#on'+i).checked)rows.push(i);
  for(let i=1;i<20&&rows.length<need;i++)if(!rows.includes(i)){q$('#on'+i).checked=true;rows.push(i)}
  rows.sort((a,b)=>a-b);const remRows=rows.filter(i=>i!==0).slice(0,uids.length);
  uids.forEach((u,k)=>{const i=remRows[k];if(i===undefined)return;q$('#nm'+i).value=ON.seats[u].name;if(ON.seats[u].animal)q$('#an'+i).value=ON.seats[u].animal;q$('#ty'+i).value='1'});
  const order=rows;_startGame();if(!started&&!P.length)return;
  remRows.forEach((ri,k)=>{const p=P[order.indexOf(ri)];if(p){p.remote=uids[k];p.human=true}});
  afterStart();
};
function afterStart(){
  ON.mode='host';roomRef(ON.code).update({state:'play',ts:Date.now()}).catch(()=>{});
  stopAll();ON.unsubs.push(cmdCol(ON.code).onSnapshot(onCmds,()=>{}));
  const ind=document.createElement('div');ind.style.cssText='position:fixed;left:6px;bottom:6px;z-index:30;font:16px monospace;background:#000c;color:#fff;padding:3px 8px;border:2px solid #6ad7ff';ind.id='onInd';document.body.appendChild(ind);
  setInterval(()=>{ind.textContent='🌐 Host · room '+ON.code+' · '+P.filter(p=>p.remote).length+' friends';if(over&&!ON.doneSent){ON.doneSent=1;roomRef(ON.code).update({state:'done'}).catch(()=>{});publish(true)}},1500);
  setInterval(()=>publish(false),500);publish(true);
}
q$('#startBtn').onclick=startGame;window.__test&&(window.__test.start=startGame);

/* host hervat een opgeslagen game: de kamer en de friends-koppelingen komen mee */
loadGame=function(){const ok=_loadGame();if(ok&&ON.db){try{const c=localStorage.getItem('pl_online_host');if(c&&P.some(p=>p.remote)){ON.mode='host';ON.code=c;if(PEER)ON.p2p.host(c).then(()=>{roomRef(c).set({host:ON.uid,state:'play',ts:Date.now()});afterStart()}).catch(e=>log('⚠️ Reopening room failed: '+(e.friendly||e.message)));else afterStart();ON.seatsRestored=1}}catch(e){}}return ok};
q$('#resB').onclick=loadGame;
window.__ON=ON;
