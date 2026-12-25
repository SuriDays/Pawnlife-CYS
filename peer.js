/* PawnLife: online spelen zonder Claude-account, peer-to-peer met PeerJS (zelfde opzet als Heatabix).
   De host is de "server": vrienden verbinden alleen met de host. Alles wat online.js in de db zet,
   wordt hier gespiegeld naar alle verbonden telefoons. API lijkt op de artifact-db (doc/collection/onSnapshot). */
'use strict';
function makeP2PDb(){
  const store={},lis=[];let peer=null,conns=[],hostConn=null,isHost=false,code='',left=false,retryT=0;
  const ICE=[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:global.stun.twilio.com:3478'},{urls:'turn:openrelay.metered.ca:80',username:'openrelayproject',credential:'openrelayproject'},{urls:'turn:openrelay.metered.ca:443',username:'openrelayproject',credential:'openrelayproject'},{urls:'turn:openrelay.metered.ca:443?transport=tcp',username:'openrelayproject',credential:'openrelayproject'}];
  const ID=c=>'pawnlife-kamer-'+c.toLowerCase();
  const clone=o=>o===undefined?undefined:JSON.parse(JSON.stringify(o));
  const snapDoc=path=>{const d=store[path];return{id:path.split('/').pop(),exists:!!d,data:()=>d?clone(d):undefined,metadata:{fromCache:false,hasPendingWrites:false}}};
  const colDocs=col=>{const n=col.split('/').length+1;return Object.keys(store).filter(k=>k.startsWith(col+'/')&&k.split('/').length===n).sort()};
  const notify=path=>{lis.slice().forEach(l=>{try{if(l.type==='doc'&&l.path===path)l.fire();else if(l.type==='col'&&path.startsWith(l.path+'/')&&path.split('/').length===l.path.split('/').length+1)l.fire()}catch(e){console.error(e)}})};
  const apply=(path,d)=>{if(d===null||d===undefined)delete store[path];else store[path]=clone(d);setTimeout(()=>notify(path),0)};
  const bcast=(msg,except)=>conns.forEach(c=>{if(c.open&&c!==except){try{c.send(msg)}catch(e){}}});
  const local=p=>/\/cmd\//.test(p);
  function write(path,d){
    if(isHost){apply(path,d);if(!local(path))bcast({t:'db',path,d})}
    else{apply(path,d);if(hostConn&&hostConn.open)hostConn.send({t:'w',path,d})}
    return Promise.resolve();
  }
  function mkDoc(path){return{id:path.split('/').pop(),path,
    get:async()=>snapDoc(path),
    set:d=>write(path,d),
    update:async d=>{if(!store[path])throw{code:'invalid_argument',message:'does not exist'};return write(path,Object.assign({},store[path],d))},
    delete:()=>write(path,null),
    onSnapshot:next=>{const l={type:'doc',path,fire:()=>next(snapDoc(path))};lis.push(l);setTimeout(()=>l.fire(),0);return()=>{const i=lis.indexOf(l);if(i>=0)lis.splice(i,1)}},
    collection:c=>mkCol(path+'/'+c)}}
  function mkCol(path){return{path,doc:id=>mkDoc(path+'/'+id),
    get:async()=>{const docs=colDocs(path).map(snapDoc);return{docs,size:docs.length,empty:!docs.length}},
    onSnapshot:next=>{let prev={};const mk=()=>{const docs=colDocs(path).map(snapDoc);const ch=[];docs.forEach(d=>{const k=path+'/'+d.id,j=JSON.stringify(store[k]);if(!(k in prev))ch.push({type:'added',doc:d,oldIndex:-1,newIndex:0});else if(prev[k]!==j)ch.push({type:'modified',doc:d,oldIndex:0,newIndex:0});prev[k]=j});Object.keys(prev).forEach(k=>{if(!(k in store)&&k.startsWith(path+'/')){ch.push({type:'removed',doc:{id:k.split('/').pop(),exists:true,data:()=>undefined},oldIndex:0,newIndex:-1});delete prev[k]}});return{docs,size:docs.length,empty:!docs.length,docChanges:()=>ch,metadata:{}}};const l={type:'col',path,fire:()=>next(mk())};lis.push(l);setTimeout(()=>l.fire(),0);return()=>{const i=lis.indexOf(l);if(i>=0)lis.splice(i,1)}}}}
  const lib=()=>new Promise((res,rej)=>{
    if(!window.Peer&&/mock=p2p/.test(location.search)&&parent.Peer)window.Peer=parent.Peer;
    if(window.Peer)return res();
    const add=(src,next)=>{const sc=document.createElement('script');sc.src=src;sc.onload=()=>res();sc.onerror=next;document.head.appendChild(sc)};
    add('peerjs.min.js',()=>add('https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',()=>add('https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',()=>rej(new Error('lib')))));
  });
  const ERR={'unavailable-id':'This room code is already in use.','peer-unavailable':'No room found with this code. Is the code right, and does the host still have the room open?',network:'No internet connection to the server.','server-error':'The connection server is not responding. Try again in a moment.','browser-incompatible':'Online play does not work in this view. Open the link in Safari or Chrome.',lib:'The connection library could not load. Check your internet.'};
  const mkErr=t=>{const e=new Error(t);e.friendly=ERR[t]||('Connection error: '+t);return e};
  const newPeer=id=>{const cfg=window.__PEERCFG||{};return new Peer(id,Object.assign({config:{iceServers:ICE}},cfg))};
  async function host(c){
    await lib();code=c;isHost=true;left=false;
    return new Promise((res,rej)=>{
      let opened=false;
      const p=peer=newPeer(ID(c));
      p.on('error',e=>{if(!opened)rej(mkErr(e.type||String(e)));else console.error('peer',e)});
      p.on('open',()=>{opened=true;res()});
      p.on('connection',cn=>{conns.push(cn);
        cn.on('open',()=>{const all={};Object.keys(store).forEach(k=>{if(!local(k))all[k]=store[k]});try{cn.send({t:'sync',all})}catch(e){console.error(e)}});
        cn.on('data',m=>{if(!m)return;if(m.t==='w'){apply(m.path,m.d);if(!local(m.path))bcast({t:'db',path:m.path,d:m.d},cn)}});
        cn.on('close',()=>{conns=conns.filter(x=>x!==cn)});cn.on('error',()=>{})});
    });
  }
  function connectGuest(c,first){
    return new Promise((res,rej)=>{
      const p=peer;const cn=hostConn=p.connect(ID(c),{reliable:true});let synced=false;
      const t=setTimeout(()=>{if(!synced){rej(mkErr('peer-unavailable'));try{cn.close()}catch(e){}}},first?20000:12000);
      cn.on('data',m=>{if(!m)return;
        if(m.t==='sync'){Object.keys(m.all||{}).forEach(k=>apply(k,m.all[k]));if(!synced){synced=true;clearTimeout(t);res()}}
        else if(m.t==='db')apply(m.path,m.d)});
      cn.on('close',()=>{if(left)return;clearTimeout(t);if(!synced){rej(mkErr('peer-unavailable'));return}
        const retry=()=>{if(left)return;connectGuest(c,false).catch(()=>{retryT=setTimeout(retry,3000)})};retryT=setTimeout(retry,2000)});
      cn.on('error',()=>{})});
  }
  async function join(c){
    await lib();code=c;isHost=false;left=false;
    await new Promise((res,rej)=>{
      const p=peer=newPeer();p.on('error',e=>{rej(mkErr(e.type||String(e)))});p.on('open',()=>res());
      p.on('disconnected',()=>{try{p.reconnect()}catch(e){}});
    });
    return connectGuest(c,true);
  }
  function leave(){left=true;clearTimeout(retryT);try{peer&&peer.destroy()}catch(e){}peer=null;conns=[];hostConn=null}
  return{db:{doc:mkDoc,collection:mkCol},host,join,leave,store};
}
