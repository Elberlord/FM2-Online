/**
 * FM2 Online PvP · sala Firebase, streaming WebRTC, mando 2 directo por libretro.
 * Se usa la partida PS1 del anfitrión en modo Versus, sin alterar la V124.
 * WebRTC puede necesitar un relay TURN en redes con NAT estricto.
 */
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,createUserWithEmailAndPassword,signOut,updateProfile} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {getDatabase,ref,get,set,update,remove,push,runTransaction,onValue,onChildAdded,onDisconnect} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import {getFirestore,doc,getDoc} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
const app=initializeApp({
 apiKey:'AIzaSyC6ZQkSyxKz2o79vHVKd0gRPyG0g7oDuMc',authDomain:'fm2-online.firebaseapp.com',projectId:'fm2-online',
 storageBucket:'fm2-online.firebasestorage.app',messagingSenderId:'55708824209',appId:'1:55708824209:web:ae5d7ad043ddb9dbdc4530'
});
const auth=getAuth(app), cloudDb=getFirestore(app), $=id=>document.getElementById(id);
const rtcConfig={iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}]};
const allowedButtons=new Set(['up','down','left','right','cross','circle','square','triangle','start','select','l1','r1','l2','r2']);
const keys={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',z:'cross',x:'circle',a:'square',s:'triangle',Enter:'start',Backspace:'select',q:'l1',e:'r1'};
let db=null,roomCode='',role=0,room=null,unsubRoom=null,unsubSignal=null,disconnectGuard=null;
let pc=null,channel=null,mediaStream=null,remoteDescriptionSet=false,pendingIce=[],emuBooted=false,emuLoading=false,emuFrameReady=false;
let user=auth.currentUser,buttonHeld=new Set(),offerBusy=false,joinBusy=false;
const heldBy={keyboard:new Set(),pointer:new Set(),gamepad:new Set()};
let guestControllerName='',lastPadHint='';
let hostCard=null,guestCard=null,readyBusy=false,bootRequested=false;
const CARD_BYTES=131072,CARD_SIGNAL_PREFIX='FM2CARD2:';
const setMessage=(id,message,error=false)=>{const n=$(id);n.textContent=String(message||'');n.classList.toggle('error',error)};
const shortError=e=>{console.error('[FM2 PvP]',e);return String(e?.code==='PERMISSION_DENIED'?'Permiso denegado por reglas de Realtime Database. Revisa database.rules.json.':e?.message||e)};
const personName=()=>($('nickname').value.trim().slice(0,24)||user?.displayName?.slice(0,24)||'Duelista');
const otherId=()=>role===1?String(room?.guestUid||''):String(room?.ownerUid||'');
const myId=()=>user?.uid||'';
const roomPath=()=>`rooms/${roomCode}`;
function validDBUrl(u){try{const v=new URL(u);return v.protocol==='https:'&&(/\.firebaseio\.com$|\.firebasedatabase\.app$/.test(v.hostname));}catch{return false}}
function connectDatabase(){const url=$('databaseurl').value.trim().replace(/\/$/,'');if(!validDBUrl(url)){setMessage('dbmsg','Copia la URL EXACTA de Realtime Database, no la de Firestore.',true);db=null;refresh();return false;}
try{db=getDatabase(app,url);localStorage.setItem('fm2_online_rtdb_url',url);setMessage('dbmsg','URL guardada. Conexión disponible para iniciar una sala.');refresh();return true}catch(e){setMessage('dbmsg',shortError(e),true);return false}}
function refresh(){const logged=!!user;quickControls(); $('signedout').hidden=logged;$('signedin').hidden=!logged;$('signeduser').textContent=user?.displayName||user?.email||'';
$('roomui').hidden=!roomCode;$('create').disabled=!logged||!db||!!roomCode||quickSearching;$('join').disabled=!logged||!db||!!roomCode||quickSearching;
$('startemu').disabled=role!==1||emuBooted||emuLoading||!emuFrameReady||!room?.guestUid||!room?.ready1||!room?.ready2||!hostCard||!guestCard;$('capturecanvas').disabled=role!==1||!room?.guestUid||!room?.ready1||!room?.ready2||!emuBooted;
$('capturescreen').disabled=role!==1||!room?.guestUid||!room?.ready1||!room?.ready2;
$('connectguest').disabled=role!==2||!room?.ready1||!room?.ready2;
$('disconnect').disabled=!pc&&!mediaStream;$('ready').disabled=!room||!otherId()&&role===2;
if(!room)return;
$('roomcode').textContent=roomCode;$('p1name').textContent=room.hostName||'Anfitrión';$('p2name').textContent=room.guestUid?(room.guestName||'Invitado'):'Esperando rival';
for(const [which,ready,presence] of [['p1',room.ready1,room?.presence?.[room.ownerUid]],['p2',room.ready2,room?.presence?.[room.guestUid]]]){
$(which+'ready').textContent=ready?'LISTO':'No listo';$(which+'ready').classList.toggle('yes',!!ready);$(which+'presence').textContent=presence===true?'● Conectado':'○ Sin señal';}
$('ready').textContent=(role===1?room.ready1:room.ready2)?'Cancelar LISTO':'Estoy listo';
$('rolemsg').textContent=role===1?'Cada duelista prepara su Memory Card desde Firebase. Cuando aparezcan ambas y estén LISTO, inicia FM2 y entra a Versus.':'Pulsa Estoy listo para enviar tu Memory Card de Historia solo a J1. Después conecta el vídeo: tu teclado o mando controla J2.';
}
async function hashBytes(bytes) {
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function base64ToBytes(base64){
  const binary=atob(base64);
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
}
function bytesToBase64(bytes){
  let result='';
  for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(result);
}
async function decompressSave(bytes,encoding){
  if(encoding==='raw+b64')return bytes;
  if(encoding!=='gzip+b64'||typeof DecompressionStream==='undefined')throw Error('Formato de Memory Card incompatible con tu navegador.');
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function loadOwnCard(){
  const u=auth.currentUser;
  if(!u||!room||u.uid!==myId())throw Error('Necesitas iniciar sesión con tu cuenta.');
  let chosen=null,slot='';
  // Primero la partida automática de Historia; si falta, las tarjetas cargadas manualmente.
  for(const candidate of ['story','main','backup']){
    const snap=await getDoc(doc(cloudDb,'players',u.uid,'saves',candidate));
    if(snap.exists()){chosen=snap.data();slot=candidate;break;}
  }
  if(!chosen)throw Error('No hay Memory Card en tu cuenta. Guarda una partida de Historia o sube tu tarjeta en Cuenta y guardados.');
  if(chosen.byteSize!==CARD_BYTES||typeof chosen.data!=='string')
    throw Error('El guardado '+slot+' no contiene una Memory Card de PS1 de 128 KiB.');
  const bytes=await decompressSave(base64ToBytes(chosen.data),chosen.encoding);
  if(bytes.byteLength!==CARD_BYTES)throw Error('La Memory Card tiene un tamaño incorrecto.');
  if(await hashBytes(bytes)!==chosen.sha256)throw Error('La Memory Card no superó la comprobación SHA-256.');
  const encoded=chosen.encoding==='raw+b64'?chosen.data:bytesToBase64(bytes);
  return {bytes,hash:chosen.sha256,data:encoded};
}
async function prepareGuestCard(payload){
  if(role!==1||!room?.guestUid||!roomCode||emuBooted||emuLoading)return;
  const parts=payload.split(':');
  if(parts.length!==3||parts[0]!=='FM2CARD2'||!/^[a-f0-9]{64}$/.test(parts[1]))throw Error('Cabecera de Memory Card inválida.');
  const bytes=base64ToBytes(parts[2]);
  if(bytes.byteLength!==CARD_BYTES||await hashBytes(bytes)!==parts[1])throw Error('La tarjeta del invitado está incompleta o dañada.');
  guestCard=bytes;
  setMessage('emumsg','Memory Card J2 recibida de forma privada. Falta iniciar FM2 con ambas tarjetas.');
  refresh();
}
function randomCode(){const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const bytes=new Uint8Array(8);crypto.getRandomValues(bytes);return [...bytes].map(v=>alphabet[v%alphabet.length]).join('')}
function cleanRoomListener(){unsubRoom?.();unsubSignal?.();unsubRoom=unsubSignal=null;disconnectGuard?.cancel?.().catch(()=>{});disconnectGuard=null;}
async function armPresence(){if(!db||!user||!roomCode)return;const p=ref(db,`${roomPath()}/presence/${user.uid}`);disconnectGuard=onDisconnect(p);await disconnectGuard.set(false);await set(p,true)}
async function receiveSignal(snap){const value=snap.val();try{
if(!value||!room)return;
const {kind,payload}=value;
if(value.sender!==otherId()){
  if(!(role===1&&kind==='request'&&typeof payload==='string'&&payload.startsWith(CARD_SIGNAL_PREFIX)))return;
  const latest=(await get(ref(db,roomPath()))).val();
  if(!latest||latest.ownerUid!==myId()||latest.guestUid!==value.sender)return;
  room=latest;
}

if(kind==='request'&&role===1&&typeof payload==='string'&&payload.startsWith(CARD_SIGNAL_PREFIX)){
  await prepareGuestCard(payload);return;
}
if(kind==='request'&&role===1){
  if(!mediaStream){setMessage('rtcmsg','J2 solicitó conectarse. Inicia la transmisión del juego.');return;}
  if(pc?.signalingState==='have-local-offer'&&pc.localDescription?.sdp){await sendSignal('offer',pc.localDescription.sdp)}
  else if(!offerBusy&&(!pc||pc.connectionState==='failed'||pc.connectionState==='closed')){await createOffer()}
}
else if(kind==='offer'&&role===2){
  if(!pc?.remoteDescription||pc.connectionState==='failed')await createGuestAnswer(payload);
}
else if(kind==='answer'&&role===1&&pc&&pc.signalingState==='have-local-offer'){await pc.setRemoteDescription({type:'answer',sdp:payload});remoteDescriptionSet=true;await flushIce();}
else if(kind==='candidate'){let data;try{data=JSON.parse(payload)}catch{return}if(pc&&remoteDescriptionSet){await pc.addIceCandidate(data)}else pendingIce.push(data)}
}catch(e){setMessage('rtcmsg','Señal P2P falló: '+shortError(e),true)}finally{if(db&&roomCode){try{await remove(snap.ref)}catch(_){}}}}
function attachRoom(code,newRole,initialRoom=null){cleanRoomListener();hostCard=null;guestCard=null;roomCode=code;role=newRole;room=initialRoom;
unsubRoom=onValue(ref(db,roomPath()),snap=>{const value=snap.val();if(!value){setMessage('roommsg','La sala se cerró.');void resetRoomLocal();return}const stillMember=newRole===1?value.ownerUid===myId():value.guestUid===myId();if(!stillMember){setMessage('roommsg','Tu plaza ya no pertenece a esta sesión.');void resetRoomLocal();return}
const priorGuest=room?.guestUid||'';room=value;refresh();if(quickSearching&&room.guestUid)void quickFound();if(priorGuest&&priorGuest!==room.guestUid){guestCard=null;stopPeer();setMessage('rtcmsg','El invitado salió de la sala.');}
setMessage('roommsg',room.guestUid?'Dos jugadores en la sala. Usad LISTO para preparar el duelo.':'Sala creada. Comparte el código con J2.');},e=>setMessage('roommsg','Error al escuchar sala: '+shortError(e),true));
unsubSignal=onChildAdded(ref(db,`signals/${code}/${myId()}`),snap=>{void receiveSignal(snap)},e=>setMessage('rtcmsg','Error en señales P2P: '+shortError(e),true));
void armPresence().catch(e=>setMessage('roommsg','No se pudo registrar presencia: '+shortError(e),true));refresh();}
/* FM2 QUICKMATCH 1.0 — emparejamiento de lobby, sin tocar emulador ni tarjetas */
let quickSearching=false, quickMatching=false, quickQueueStop=null, quickExitGuard=null;
let quickSession=0;
function quickMessage(message){
  const el=$('quickstatus');
  if(el){el.textContent=message||'';el.hidden=!message;}
}
function quickControls(){
  const btn=$('quickmatch'),cancel=$('quickcancel');
  if(btn)btn.disabled=!user||!db||!!roomCode||quickSearching;
  if(cancel)cancel.hidden=!quickSearching;
}
async function quickUnpublish(){
  try{await quickExitGuard?.cancel?.()}catch(_){ }
  quickExitGuard=null;
  if(db&&user){try{await remove(ref(db,`quickHosts/${user.uid}`))}catch(e){console.warn('No se pudo quitar anuncio:',e)}}
}
async function quickStop(closeEmptyRoom=true){
  ++quickSession;
  quickSearching=false;
  quickQueueStop?.();quickQueueStop=null;
  await quickUnpublish();
  if(closeEmptyRoom&&role===1&&roomCode&&!room?.guestUid)await leaveRoom();
  quickMatching=false;
  quickMessage('');quickControls();
}
async function quickFound(){
  if(!quickSearching)return;
  quickSearching=false;++quickSession;
  quickQueueStop?.();quickQueueStop=null;
  await quickUnpublish();
  quickMatching=false;
  quickMessage('Rival encontrado · Pulsa LISTO para cargar tu Memory Card.');
  quickControls();
}
async function quickAdvertise(){
  if(!db||!user||role!==1||!roomCode)throw Error('No se pudo crear la sala rápida.');
  const path=ref(db,`quickHosts/${myId()}`);
  quickExitGuard=onDisconnect(path);
  await quickExitGuard.remove();
  await set(path,{code:roomCode,name:personName(),createdAt:Date.now()});
}
async function quickHost(session){
  if(!quickSearching||session!==quickSession||roomCode)return;
  quickMessage('Buscando rival…');
  await createRoom();
  if(!quickSearching||session!==quickSession){
    if(role===1&&roomCode&&!room?.guestUid)await leaveRoom();
    return;
  }
  if(role!==1||!roomCode)throw Error('No se pudo abrir una sala para el duelo rápido.');
  await quickAdvertise();
}
async function quickReconcile(value){
  if(!quickSearching||quickMatching||!db||!user)return;
  const session=quickSession;
  if(room?.guestUid&&role===1){void quickFound();return}
  if(role===2){void quickFound();return}
  const list=Object.entries(value||{}).map(([uid,v])=>({uid,...v}))
    .filter(v=>/^[A-Z2-9]{8}$/.test(String(v.code||''))&&Number.isFinite(v.createdAt)&&v.createdAt>Date.now()-600000)
    .sort((a,b)=>a.createdAt-b.createdAt||a.uid.localeCompare(b.uid));
  const own=list.find(v=>v.uid===myId());
  const target=list.find(v=>v.uid!==myId()&&(role===0||!own||v.createdAt<own.createdAt||(v.createdAt===own.createdAt&&v.uid<own.uid)));
  quickMatching=true;
  try{
    if(target){
      if(role===1){
        const latest=(await get(ref(db,roomPath()))).val();
        if(latest?.guestUid){void quickFound();return}
        await quickUnpublish();
        await leaveRoom();
      }
      if(!quickSearching||session!==quickSession)return;
      quickMessage('Rival encontrado · Conectando duelo…');
      $('code').value=target.code;
      await joinRoom();
      if(role===2){void quickFound();return}
    }
    if(!roomCode&&quickSearching&&session===quickSession)await quickHost(session);
  }catch(e){
    console.warn('Duelo rápido:',e);
    if(quickSearching&&session===quickSession){
      void quickStop().then(()=>quickMessage('No se pudo encontrar rival. Puedes reintentar.')); 
    }
  }finally{quickMatching=false;quickControls()}
}
function quickBegin(){
  if(quickSearching||roomCode||!db||!user)return;
  quickSearching=true;++quickSession;
  quickMessage('Buscando rival…');quickControls();
  quickQueueStop=onValue(ref(db,'quickHosts'),snap=>{void quickReconcile(snap.val())},e=>{
    const reason='No se pudo buscar rival: '+shortError(e);
    void quickStop().then(()=>quickMessage(reason));
  });
}
function quickInitialize(){
  const tools=$('lobbypanel')?.querySelector('.join-tools');
  if(!tools||$('quickmatch'))return;
  const row=document.createElement('div');
  row.className='quick-match-row';
  row.innerHTML='<button type="button" id="quickmatch" class="primary quick-match-button" disabled>⚡ Duelo rápido</button><span id="quickstatus" class="quick-match-status" role="status" aria-live="polite" hidden></span><button type="button" id="quickcancel" class="subtle-button quick-cancel" hidden>Cancelar</button>';
  tools.before(row);
  $('quickmatch').addEventListener('click',quickBegin);
  $('quickcancel').addEventListener('click',()=>{void quickStop()});
  quickControls();
}
/* FIN FM2 QUICKMATCH */

async function createRoom(){if(!db||!user||roomCode)return;const name=personName();for(let attempt=0;attempt<5;attempt++){const code=randomCode();const value={schema:'fm2-pvp-lab-v1',code,ownerUid:myId(),guestUid:'',hostName:name,guestName:'',ready1:false,ready2:false,createdAt:Date.now(),phase:'waiting'};
try{await set(ref(db,`rooms/${code}`),value);attachRoom(code,1,value);setMessage('roommsg','Sala creada: '+code);return}catch(e){if(attempt===4){setMessage('roommsg','No se pudo crear la sala: '+shortError(e),true);return}}}}
async function joinRoom(){if(joinBusy)return;joinBusy=true;try{if(!db||!user||roomCode)return;const code=$('code').value.trim().toUpperCase();if(!/^[A-Z2-9]{8}$/.test(code))throw Error('Introduce un código válido de 8 caracteres.');const roomRef=ref(db,`rooms/${code}`);const snap=await get(roomRef);if(!snap.exists())throw Error('La sala no existe.');const data=snap.val();if(data.ownerUid===myId())throw Error('No puedes ocupar ambos mandos desde la misma cuenta.');if(data.phase!=='waiting')throw Error('Sala cerrada o en juego.');const claim=await runTransaction(ref(db,`rooms/${code}/guestUid`),v=>v===''?myId():undefined,{applyLocally:false});if(!claim.committed)throw Error('Otro jugador ocupó J2.');try{await set(ref(db,`rooms/${code}/guestName`),personName());await set(ref(db,`rooms/${code}/ready2`),false);}catch(err){await set(ref(db,`rooms/${code}/guestUid`),'').catch(()=>{});throw err}attachRoom(code,2,{...data,guestUid:myId(),guestName:personName()});setMessage('roommsg','Unido como J2 a '+code);}catch(e){setMessage('roommsg',shortError(e),true)}finally{joinBusy=false}}
async function setReady(){
  if(!roomCode||!db||!room||readyBusy)return;
  const codeAtStart=roomCode,roleAtStart=role;
  const field=roleAtStart===1?'ready1':'ready2';
  readyBusy=true;$('ready').disabled=true;
  try{
    if(room[field]){
      await set(ref(db,`${roomPath()}/${field}`),false);
      if(roleAtStart===1)hostCard=null;
      setMessage('roommsg','Estado LISTO cancelado.');
    }else{
      setMessage('roommsg','Recuperando tu partida de Historia desde Firebase…');
      const card=await loadOwnCard();
      if(roomCode!==codeAtStart||role!==roleAtStart)throw Error('La sala cambió mientras se preparaba la tarjeta.');
      if(roleAtStart===1){
        hostCard=card.bytes;
      }else{
        // Los datos de J2 viajan cifrados por HTTPS hasta los mensajes privados de sala.
        // La sala existente admite solicitudes de hasta 190k caracteres sin alterar reglas.
        const signal=CARD_SIGNAL_PREFIX+card.hash+':'+card.data;
        if(signal.length>190000)throw Error('La tarjeta supera el límite de la señal privada.');
        await sendSignal('request',signal);
      }
      await set(ref(db,`${roomPath()}/${field}`),true);
      setMessage('roommsg','Memory Card cargada desde Firebase. Ya estás LISTO.');
    }
  }catch(e){setMessage('roommsg','No se pudo preparar la Memory Card: '+shortError(e),true)}
  finally{readyBusy=false;refresh()}
}
async function leaveRoom(){if(!roomCode||!db||!user)return;const oldPath=roomPath(),oldRole=role;try{await disconnectGuard?.cancel?.();if(oldRole===1){await remove(ref(db,oldPath));}else{await set(ref(db,`${oldPath}/ready2`),false);await set(ref(db,`${oldPath}/guestName`),'');await set(ref(db,`${oldPath}/presence/${myId()}`),false);await set(ref(db,`${oldPath}/guestUid`),'');}}catch(e){setMessage('roommsg','No se pudo cerrar correctamente: '+shortError(e),true);return}await resetRoomLocal();setMessage('roommsg','Has salido de la sala.');}
async function resetRoomLocal(){const old=role;stopPeer();cleanRoomListener();hostCard=null;guestCard=null;role=0;roomCode='';room=null;if(old===1&&emuBooted){setMessage('emumsg','El emulador local puede seguir abierto; no se borró tu partida.')}refresh()}
async function sendSignal(kind,payload){if(!room||!db||!otherId())throw Error('El rival no está en la sala.');let data=typeof payload==='string'?payload:JSON.stringify(payload);if(data.length>190000)throw Error('La señal P2P supera el límite permitido.');await push(ref(db,`signals/${roomCode}/${otherId()}`),{sender:myId(),kind,payload:data,createdAt:Date.now()})}
function releaseRemoteHost(){
 if(role===1)$('emuframe').contentWindow?.postMessage({scope:'fm2-pvp',type:'release-all'},location.origin);
}
function stopPeer(){for(const button of buttonHeld)sendButton(button,false);buttonHeld.clear();for(const set of Object.values(heldBy))set.clear();releaseRemoteHost();try{channel?.close()}catch{}channel=null;try{pc?.close()}catch{}pc=null;remoteDescriptionSet=false;pendingIce=[];offerBusy=false;
if(mediaStream){mediaStream.getTracks().forEach(t=>t.stop());mediaStream=null}const video=$('remotevideo');video.srcObject=null;video.hidden=true;refresh();}
function startPeer(){try{channel?.close()}catch{}channel=null;try{pc?.close()}catch{}pc=null;remoteDescriptionSet=false;
// Mantener pendingIce: los candidatos pueden llegar antes que la oferta.
pc=new RTCPeerConnection(rtcConfig);pc.onicecandidate=e=>{if(e.candidate)void sendSignal('candidate',e.candidate.toJSON()).catch(err=>setMessage('rtcmsg',shortError(err),true))};
pc.onconnectionstatechange=()=>{setMessage('rtcmsg','WebRTC: '+pc?.connectionState);if(pc?.connectionState==='failed')setMessage('rtcmsg','Conexión P2P fallida. Podría necesitar TURN en esta red.',true)};
pc.ontrack=e=>{if(role===2){const v=$('remotevideo');v.srcObject=e.streams[0]||new MediaStream([e.track]);v.hidden=false;void v.play().catch(()=>{});setMessage('rtcmsg','Recibiendo vídeo del anfitrión.')}};
pc.ondatachannel=e=>{if(role===2){channel=e.channel;attachDataChannel(channel)}};
return pc;}
function attachDataChannel(ch){
  ch.onopen=()=>{setMessage('rtcmsg','Canal de controles conectado (WebRTC).');if(role===2){for(const name of buttonHeld)sendButton(name,true)}refresh()};
  ch.onclose=()=>{releaseRemoteHost();setMessage('rtcmsg','Canal de controles cerrado.')};
  ch.onerror=()=>setMessage('rtcmsg','Error en el canal del mando remoto.',true);
  if(role===1)ch.onmessage=e=>{try{
    const m=JSON.parse(e.data);
    if(m?.type!=='button'||!allowedButtons.has(m.button)||typeof m.down!=='boolean')return;
    $('emuframe').contentWindow?.postMessage({scope:'fm2-pvp',type:'button',name:m.button,down:m.down},location.origin);
  }catch(err){console.warn('Mando remoto rechazado:',err)}};
  if(role===2)ch.onmessage=e=>{try{const m=JSON.parse(e.data);if(m?.type==='pad-ready'){setMessage('padmsg','Mando J2 enlazado directamente a la PlayStation.');}if(m?.type==='pad-error')setMessage('padmsg',m.text,true)}catch{}};
}
async function flushIce(){if(!pc||!remoteDescriptionSet)return;const pending=pendingIce.splice(0);for(const c of pending){try{await pc.addIceCandidate(c)}catch(e){console.warn('ICE rechazado',e)}}}
async function createOffer(){if(role!==1||!mediaStream||offerBusy||!room?.guestUid)return;offerBusy=true;try{const conn=startPeer();for(const track of mediaStream.getTracks())conn.addTrack(track,mediaStream);channel=conn.createDataChannel('fm2-pad',{ordered:true});attachDataChannel(channel);const offer=await conn.createOffer();await conn.setLocalDescription(offer);await sendSignal('offer',offer.sdp);setMessage('rtcmsg','Oferta de vídeo enviada a J2. Esperando respuesta...')}catch(e){setMessage('rtcmsg','No se pudo crear oferta: '+shortError(e),true)}finally{offerBusy=false;refresh()}}
async function createGuestAnswer(sdp){if(role!==2)return;const conn=startPeer();await conn.setRemoteDescription({type:'offer',sdp});remoteDescriptionSet=true;await flushIce();const answer=await conn.createAnswer();await conn.setLocalDescription(answer);await sendSignal('answer',answer.sdp);setMessage('rtcmsg','Respuesta enviada. Estableciendo conexión...');}
async function startScreen(useCanvas){if(role!==1||!room?.ready1||!room?.ready2)return;try{stopPeer();if(useCanvas){const doc=$('emuframe').contentDocument;const canvas=doc?.querySelector('#game canvas');if(!canvas||typeof canvas.captureStream!=='function')throw Error('El lienzo del emulador no está disponible. Inicia FM2 y espera a que aparezca la imagen.');mediaStream=canvas.captureStream(25);if(mediaStream.getVideoTracks().length===0)throw Error('EmulatorJS todavía no dibuja vídeo.');}else{
if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Tu navegador no permite compartir pestañas.');mediaStream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:25},audio:true});mediaStream.getVideoTracks()[0]?.addEventListener('ended',()=>{stopPeer();setMessage('rtcmsg','La transmisión finalizó.')});}
setMessage('rtcmsg','Transmisión preparada. Creando enlace para J2...');refresh();await createOffer();}catch(e){setMessage('rtcmsg','Captura falló: '+shortError(e),true)}}
async function connectGuest(){if(role!==2||!room?.ready1||!room?.ready2)return;try{await sendSignal('request','connect');setMessage('rtcmsg','Solicitando conexión al anfitrión...')}catch(e){setMessage('rtcmsg',shortError(e),true)}}
function sendButton(button,down){
  if(!allowedButtons.has(button)||role!==2||!channel||channel.readyState!=='open')return false;
  try{channel.send(JSON.stringify({type:'button',button,down}));return true}
  catch(e){setMessage('padmsg',shortError(e),true);return false}
}
function setButtonSource(name,down,source){
  if(!allowedButtons.has(name)||role!==2)return;
  const pressed=heldBy[source];
  if(!pressed)return;
  if(down)pressed.add(name);else pressed.delete(name);
  const combined=Object.values(heldBy).some(set=>set.has(name));
  if(combined===buttonHeld.has(name))return;
  if(combined)buttonHeld.add(name);else buttonHeld.delete(name);
  sendButton(name,combined);
}
for(const button of document.querySelectorAll('[data-button]')){
  const name=button.dataset.button;
  const release=()=>{button.classList.remove('down');setButtonSource(name,false,'pointer')};
  button.addEventListener('pointerdown',e=>{
    if(e.cancelable)e.preventDefault();
    button.setPointerCapture?.(e.pointerId);
    button.classList.add('down');setButtonSource(name,true,'pointer');
  });
  button.addEventListener('pointerup',release);
  button.addEventListener('pointercancel',release);
  button.addEventListener('lostpointercapture',release);
}
window.addEventListener('keydown',e=>{
  if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.ctrlKey||e.altKey||e.metaKey)return;
  const name=keys[e.key];if(!name||e.repeat||role!==2)return;
  e.preventDefault();setButtonSource(name,true,'keyboard');
});
window.addEventListener('keyup',e=>{
  const name=keys[e.key];if(!name||role!==2)return;
  e.preventDefault();setButtonSource(name,false,'keyboard');
});
// Mando Bluetooth/USB del invitado: Gamepad API, índices estándar (Xbox/PlayStation).
// Solo se envían CAMBIOS de botón, nunca una ráfaga de pulsaciones por frame.
const gamepadMap={
  0:'cross',1:'circle',2:'square',3:'triangle',4:'l1',5:'r1',6:'l2',7:'r2',
  8:'select',9:'start',12:'up',13:'down',14:'left',15:'right'
};
function pollGuestGamepad(){
  if(role===2){
    let all=[];try{if(typeof navigator.getGamepads==='function')all=Array.from(navigator.getGamepads()||[]).filter(Boolean)}catch{}
    const pad=all.find(g=>g.mapping==='standard')||all[0];
    const wanted=new Set();
    if(pad){
      for(const [i,name] of Object.entries(gamepadMap)){
        if(pad.buttons?.[Number(i)]?.pressed)wanted.add(name);
      }
      const ax=pad.axes?.[0]||0,ay=pad.axes?.[1]||0;
      if(ax<-.55)wanted.add('left');else if(ax>.55)wanted.add('right');
      if(ay<-.55)wanted.add('up');else if(ay>.55)wanted.add('down');
    }
    const label=pad?'Mando Bluetooth/USB detectado: '+pad.id.slice(0,36):'Sin mando Bluetooth · teclado disponible';
    if(label!==guestControllerName){guestControllerName=label;if(!$('padmsg').textContent.includes('enlazado directamente'))setMessage('padmsg',label)}
    for(const name of [...heldBy.gamepad])if(!wanted.has(name))setButtonSource(name,false,'gamepad');
    for(const name of wanted)if(!heldBy.gamepad.has(name))setButtonSource(name,true,'gamepad');
  }
  requestAnimationFrame(pollGuestGamepad);
}
requestAnimationFrame(pollGuestGamepad);
window.addEventListener('blur',()=>{
  for(const name of buttonHeld)sendButton(name,false);
  buttonHeld.clear();for(const set of Object.values(heldBy))set.clear();
});
window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==$('emuframe').contentWindow||event.data?.scope!=='fm2-emulator')return;
  const m=event.data;
  if(m.type==='frame-ready'){emuFrameReady=true;refresh()}
  if(m.type==='ready'){emuBooted=true;emuLoading=false;refresh()}
  if(m.type==='memory-error'){emuLoading=false;setMessage('emumsg',m.text,true);refresh();return}
  if(m.type==='error'){emuLoading=false;refresh()}
  if(m.type==='pad-ack'&&role===1&&room?.guestUid){
    if(channel?.readyState==='open')channel.send(JSON.stringify({type:'pad-ready'}));
    setMessage('padmsg','Mando 2 reconocido por el emulador.');
    return;
  }
  if(m.type==='pad-error'&&role===1&&room?.guestUid){
    if(channel?.readyState==='open')channel.send(JSON.stringify({type:'pad-error',text:m.text}));
    setMessage('padmsg',m.text,true);
    return;
  }
  setMessage('emumsg',m.text,m.type==='error');
});
$('loginform').addEventListener('submit',async e=>{e.preventDefault();try{await signInWithEmailAndPassword(auth,$('email').value.trim(),$('password').value);setMessage('authmsg','Sesión iniciada correctamente.')}catch(err){setMessage('authmsg',shortError(err),true)}});
$('register').addEventListener('click',async()=>{try{const r=await createUserWithEmailAndPassword(auth,$('email').value.trim(),$('password').value);await updateProfile(r.user,{displayName:personName()}).catch(()=>{});setMessage('authmsg','Cuenta creada correctamente.')}catch(e){setMessage('authmsg',shortError(e),true)}});
$('logout').addEventListener('click',async()=>{if(quickSearching)await quickStop();if(roomCode)await leaveRoom();await signOut(auth).catch(e=>setMessage('authmsg',shortError(e),true))});
$('savedb').addEventListener('click',connectDatabase);$('create').addEventListener('click',createRoom);$('join').addEventListener('click',joinRoom);$('ready').addEventListener('click',setReady);$('leave').addEventListener('click',async()=>{if(quickSearching)await quickStop(false);await leaveRoom();});
$('copycode').addEventListener('click',()=>{void navigator.clipboard.writeText(roomCode).then(()=>setMessage('roommsg','Código copiado.')).catch(()=>setMessage('roommsg','Copia el código que aparece arriba.'))});
$('startemu').addEventListener('click',()=>{
  if(role!==1||emuBooted||emuLoading||!emuFrameReady)return;
  if(!room?.ready1||!room?.ready2||!hostCard||!guestCard){
    setMessage('emumsg','Antes del Versus, ambos jugadores deben estar LISTO con su Memory Card de Historia.',true);return;
  }
  const frame=$('emuframe');
  // Copias independientes, para no modificar la tarjeta original de Historia.
  frame.contentWindow?.postMessage({scope:'fm2-pvp',type:'boot',card1:hostCard.slice(),card2:guestCard.slice()},location.origin);
  emuLoading=true;refresh();
  setMessage('emumsg','Preparando PlayStation con Memory Card 1 y 2. Después selecciona Versus.');
});
$('capturecanvas').addEventListener('click',()=>void startScreen(true));$('capturescreen').addEventListener('click',()=>void startScreen(false));$('connectguest').addEventListener('click',connectGuest);$('disconnect').addEventListener('click',()=>{stopPeer();setMessage('rtcmsg','Conexión detenida.')});
quickInitialize();
onAuthStateChanged(auth,next=>{if(!next&&roomCode)void resetRoomLocal();user=next;refresh();if(user&&$('nickname').value==='')$('nickname').value=(user.displayName||user.email.split('@')[0]||'Duelista').slice(0,24)});
// No depender de un único postMessage de arranque: el iframe puede cargar antes que este módulo.
$('emuframe').addEventListener('load',()=>{emuFrameReady=true;refresh()});
if($('emuframe').contentDocument?.readyState==='complete')emuFrameReady=true;
$('databaseurl').value=localStorage.getItem('fm2_online_rtdb_url')||'';if($('databaseurl').value)connectDatabase();refresh();
