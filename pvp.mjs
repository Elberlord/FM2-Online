/**
 * FM2 Online PvP Lab v0.2 — Firebase lobby + WebRTC streaming/input experiment.
 * Hallvalla-inspired room ownership, atomic J2 claim and onDisconnect presence.
 * The PS1 emulator's P2 keyboard integration is NOT asserted as tested.
 */
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,createUserWithEmailAndPassword,signOut,updateProfile} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {getDatabase,ref,get,set,update,remove,push,runTransaction,onValue,onChildAdded,onDisconnect} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
const app=initializeApp({
 apiKey:'AIzaSyC6ZQkSyxKz2o79vHVKd0gRPyG0g7oDuMc',authDomain:'fm2-online.firebaseapp.com',projectId:'fm2-online',
 storageBucket:'fm2-online.firebasestorage.app',messagingSenderId:'55708824209',appId:'1:55708824209:web:ae5d7ad043ddb9dbdc4530'
});
const auth=getAuth(app), $=id=>document.getElementById(id);
const rtcConfig={iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}]};
const allowedButtons=new Set(['up','down','left','right','cross','circle','square','triangle','start','select','l1','r1','l2','r2']);
const keys={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',z:'cross',x:'circle',a:'square',s:'triangle',Enter:'start',Backspace:'select',q:'l1',e:'r1'};
let db=null,roomCode='',role=0,room=null,unsubRoom=null,unsubSignal=null,disconnectGuard=null;
let pc=null,channel=null,mediaStream=null,remoteDescriptionSet=false,pendingIce=[],emuBooted=false;
let user=auth.currentUser,buttonHeld=new Set(),offerBusy=false,joinBusy=false;
const setMessage=(id,message,error=false)=>{const n=$(id);n.textContent=String(message||'');n.classList.toggle('error',error)};
const shortError=e=>{console.error('[FM2 PvP]',e);return String(e?.code==='PERMISSION_DENIED'?'Permiso denegado por reglas de Realtime Database. Revisa database.rules.json.':e?.message||e)};
const personName=()=>($('nickname').value.trim().slice(0,24)||user?.displayName?.slice(0,24)||'Duelista');
const otherId=()=>role===1?String(room?.guestUid||''):String(room?.ownerUid||'');
const myId=()=>user?.uid||'';
const roomPath=()=>`rooms/${roomCode}`;
function validDBUrl(u){try{const v=new URL(u);return v.protocol==='https:'&&(/\.firebaseio\.com$|\.firebasedatabase\.app$/.test(v.hostname));}catch{return false}}
function connectDatabase(){const url=$('databaseurl').value.trim().replace(/\/$/,'');if(!validDBUrl(url)){setMessage('dbmsg','Copia la URL EXACTA de Realtime Database, no la de Firestore.',true);db=null;refresh();return false;}
try{db=getDatabase(app,url);localStorage.setItem('fm2_online_rtdb_url',url);setMessage('dbmsg','URL guardada. Conexión disponible para iniciar una sala.');refresh();return true}catch(e){setMessage('dbmsg',shortError(e),true);return false}}
function refresh(){const logged=!!user; $('signedout').hidden=logged;$('signedin').hidden=!logged;$('signeduser').textContent=user?.displayName||user?.email||'';
$('roomui').hidden=!roomCode;$('create').disabled=!logged||!db||!!roomCode;$('join').disabled=!logged||!db||!!roomCode;
$('startemu').disabled=role!==1;$('capturecanvas').disabled=role!==1||!room?.guestUid||!room?.ready1||!room?.ready2||!emuBooted;
$('capturescreen').disabled=role!==1||!room?.guestUid||!room?.ready1||!room?.ready2;
$('connectguest').disabled=role!==2||!room?.ready1||!room?.ready2;
$('disconnect').disabled=!pc&&!mediaStream;$('ready').disabled=!room||!otherId()&&role===2;
if(!room)return;
$('roomcode').textContent=roomCode;$('p1name').textContent=room.hostName||'Anfitrión';$('p2name').textContent=room.guestUid?(room.guestName||'Invitado'):'Esperando rival';
for(const [which,ready,presence] of [['p1',room.ready1,room?.presence?.[room.ownerUid]],['p2',room.ready2,room?.presence?.[room.guestUid]]]){
$(which+'ready').textContent=ready?'LISTO':'No listo';$(which+'ready').classList.toggle('yes',!!ready);$(which+'presence').textContent=presence===true?'● Conectado':'○ Sin señal';}
$('ready').textContent=(role===1?room.ready1:room.ready2)?'Cancelar LISTO':'Estoy listo';
$('rolemsg').textContent=role===1?'Eres J1 (anfitrión). Carga tu disco local y comparte el vídeo.':'Eres J2 (invitado). Cuando ambos estén LISTO, pulsa Conectarme.';
}
function randomCode(){const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const bytes=new Uint8Array(8);crypto.getRandomValues(bytes);return [...bytes].map(v=>alphabet[v%alphabet.length]).join('')}
function cleanRoomListener(){unsubRoom?.();unsubSignal?.();unsubRoom=unsubSignal=null;disconnectGuard?.cancel?.().catch(()=>{});disconnectGuard=null;}
async function armPresence(){if(!db||!user||!roomCode)return;const p=ref(db,`${roomPath()}/presence/${user.uid}`);disconnectGuard=onDisconnect(p);await disconnectGuard.set(false);await set(p,true)}
async function receiveSignal(snap){const value=snap.val();try{if(!value||!room||value.sender!==otherId())return;const {kind,payload}=value;
if(kind==='request'&&role===1){if(!mediaStream){setMessage('rtcmsg','J2 solicitó conectarse. Inicia la transmisión del emulador.');return;}await createOffer();}
else if(kind==='offer'&&role===2){await createGuestAnswer(payload)}
else if(kind==='answer'&&role===1&&pc){await pc.setRemoteDescription({type:'answer',sdp:payload});remoteDescriptionSet=true;await flushIce();}
else if(kind==='candidate'){let data;try{data=JSON.parse(payload)}catch{return}if(pc&&remoteDescriptionSet){await pc.addIceCandidate(data)}else pendingIce.push(data)}
}catch(e){setMessage('rtcmsg','Señal P2P falló: '+shortError(e),true)}finally{if(db&&roomCode){try{await remove(snap.ref)}catch(_){}}}}
function attachRoom(code,newRole,initialRoom=null){cleanRoomListener();roomCode=code;role=newRole;room=initialRoom;
unsubRoom=onValue(ref(db,roomPath()),snap=>{const value=snap.val();if(!value){setMessage('roommsg','La sala se cerró.');void resetRoomLocal();return}const stillMember=newRole===1?value.ownerUid===myId():value.guestUid===myId();if(!stillMember){setMessage('roommsg','Tu plaza ya no pertenece a esta sesión.');void resetRoomLocal();return}
const priorGuest=room?.guestUid||'';room=value;refresh();if(priorGuest&&priorGuest!==room.guestUid){stopPeer();setMessage('rtcmsg','El invitado salió de la sala.');}
setMessage('roommsg',room.guestUid?'Dos jugadores en la sala. Usad LISTO para preparar el duelo.':'Sala creada. Comparte el código con J2.');},e=>setMessage('roommsg','Error al escuchar sala: '+shortError(e),true));
unsubSignal=onChildAdded(ref(db,`signals/${code}/${myId()}`),snap=>{void receiveSignal(snap)},e=>setMessage('rtcmsg','Error en señales P2P: '+shortError(e),true));
void armPresence().catch(e=>setMessage('roommsg','No se pudo registrar presencia: '+shortError(e),true));refresh();}
async function createRoom(){if(!db||!user||roomCode)return;const name=personName();for(let attempt=0;attempt<5;attempt++){const code=randomCode();const value={schema:'fm2-pvp-lab-v1',code,ownerUid:myId(),guestUid:'',hostName:name,guestName:'',ready1:false,ready2:false,createdAt:Date.now(),phase:'waiting'};
try{await set(ref(db,`rooms/${code}`),value);attachRoom(code,1,value);setMessage('roommsg','Sala creada: '+code);return}catch(e){if(attempt===4){setMessage('roommsg','No se pudo crear la sala: '+shortError(e),true);return}}}}
async function joinRoom(){if(joinBusy)return;joinBusy=true;try{if(!db||!user||roomCode)return;const code=$('code').value.trim().toUpperCase();if(!/^[A-Z2-9]{8}$/.test(code))throw Error('Introduce un código válido de 8 caracteres.');const roomRef=ref(db,`rooms/${code}`);const snap=await get(roomRef);if(!snap.exists())throw Error('La sala no existe.');const data=snap.val();if(data.ownerUid===myId())throw Error('No puedes ocupar ambos mandos desde la misma cuenta.');if(data.phase!=='waiting')throw Error('Sala cerrada o en juego.');const claim=await runTransaction(ref(db,`rooms/${code}/guestUid`),v=>v===''?myId():undefined,{applyLocally:false});if(!claim.committed)throw Error('Otro jugador ocupó J2.');try{await update(roomRef,{guestName:personName(),ready2:false});}catch(err){await set(ref(db,`rooms/${code}/guestUid`),'').catch(()=>{});throw err}attachRoom(code,2,{...data,guestUid:myId(),guestName:personName()});setMessage('roommsg','Unido como J2 a '+code);}catch(e){setMessage('roommsg',shortError(e),true)}finally{joinBusy=false}}
async function setReady(){if(!roomCode||!db||!room)return;const field=role===1?'ready1':'ready2';try{await set(ref(db,`${roomPath()}/${field}`),!room[field]);setMessage('roommsg','Estado actualizado.')}catch(e){setMessage('roommsg',shortError(e),true)}}
async function leaveRoom(){if(!roomCode||!db||!user)return;const oldPath=roomPath(),oldRole=role;try{await disconnectGuard?.cancel?.();if(oldRole===1){await remove(ref(db,oldPath));}else{await set(ref(db,`${oldPath}/ready2`),false);await set(ref(db,`${oldPath}/guestName`),'');await set(ref(db,`${oldPath}/presence/${myId()}`),false);await set(ref(db,`${oldPath}/guestUid`),'');}}catch(e){setMessage('roommsg','No se pudo cerrar correctamente: '+shortError(e),true);return}await resetRoomLocal();setMessage('roommsg','Has salido de la sala.');}
async function resetRoomLocal(){const old=role;stopPeer();cleanRoomListener();role=0;roomCode='';room=null;if(old===1&&emuBooted){setMessage('emumsg','El emulador local puede seguir abierto; no se borró tu partida.')}refresh()}
async function sendSignal(kind,payload){if(!room||!db||!otherId())throw Error('El rival no está en la sala.');let data=typeof payload==='string'?payload:JSON.stringify(payload);if(data.length>190000)throw Error('La señal P2P supera el límite permitido.');await push(ref(db,`signals/${roomCode}/${otherId()}`),{sender:myId(),kind,payload:data,createdAt:Date.now()})}
function stopPeer(){for(const button of buttonHeld)sendButton(button,false);buttonHeld.clear();try{channel?.close()}catch{}channel=null;try{pc?.close()}catch{}pc=null;remoteDescriptionSet=false;pendingIce=[];offerBusy=false;
if(mediaStream){mediaStream.getTracks().forEach(t=>t.stop());mediaStream=null}const video=$('remotevideo');video.srcObject=null;video.hidden=true;refresh();}
function startPeer(){try{channel?.close()}catch{}channel=null;try{pc?.close()}catch{}pc=null;remoteDescriptionSet=false;
pc=new RTCPeerConnection(rtcConfig);pc.onicecandidate=e=>{if(e.candidate)void sendSignal('candidate',e.candidate.toJSON()).catch(err=>setMessage('rtcmsg',shortError(err),true))};
pc.onconnectionstatechange=()=>{setMessage('rtcmsg','WebRTC: '+pc?.connectionState);if(pc?.connectionState==='failed')setMessage('rtcmsg','Conexión P2P fallida. Podría necesitar TURN en esta red.',true)};
pc.ontrack=e=>{if(role===2){const v=$('remotevideo');v.srcObject=e.streams[0]||new MediaStream([e.track]);v.hidden=false;void v.play().catch(()=>{});setMessage('rtcmsg','Recibiendo vídeo del anfitrión.')}};
pc.ondatachannel=e=>{if(role===2){channel=e.channel;attachDataChannel(channel)}};
return pc;}
function attachDataChannel(ch){ch.onopen=()=>{setMessage('rtcmsg','Canal de controles conectado (WebRTC).');refresh()};ch.onclose=()=>setMessage('rtcmsg','Canal de controles cerrado.');ch.onerror=e=>setMessage('rtcmsg','Error de canal de controles.',true);
if(role===1)ch.onmessage=e=>{try{const m=JSON.parse(e.data);if(m?.type!=='button'||!allowedButtons.has(m.button)||typeof m.down!=='boolean')return;const iframe=$('emuframe');iframe.contentWindow?.postMessage({scope:'fm2-pvp',type:'button',name:m.button,down:m.down},location.origin)}catch(err){console.warn('Mando remoto rechazado:',err)}}}
async function flushIce(){if(!pc||!remoteDescriptionSet)return;const pending=pendingIce.splice(0);for(const c of pending){try{await pc.addIceCandidate(c)}catch(e){console.warn('ICE rechazado',e)}}}
async function createOffer(){if(role!==1||!mediaStream||offerBusy||!room?.guestUid)return;offerBusy=true;try{const conn=startPeer();for(const track of mediaStream.getTracks())conn.addTrack(track,mediaStream);channel=conn.createDataChannel('fm2-pad',{ordered:true});attachDataChannel(channel);const offer=await conn.createOffer();await conn.setLocalDescription(offer);await sendSignal('offer',offer.sdp);setMessage('rtcmsg','Oferta de vídeo enviada a J2. Esperando respuesta...')}catch(e){setMessage('rtcmsg','No se pudo crear oferta: '+shortError(e),true)}finally{offerBusy=false;refresh()}}
async function createGuestAnswer(sdp){if(role!==2)return;const conn=startPeer();await conn.setRemoteDescription({type:'offer',sdp});remoteDescriptionSet=true;await flushIce();const answer=await conn.createAnswer();await conn.setLocalDescription(answer);await sendSignal('answer',answer.sdp);setMessage('rtcmsg','Respuesta enviada. Estableciendo conexión...');}
async function startScreen(useCanvas){if(role!==1||!room?.ready1||!room?.ready2)return;try{stopPeer();if(useCanvas){const doc=$('emuframe').contentDocument;const canvas=doc?.querySelector('#game canvas');if(!canvas||typeof canvas.captureStream!=='function')throw Error('El lienzo del emulador no está disponible. Inicia FM2 y espera a que aparezca la imagen.');mediaStream=canvas.captureStream(25);if(mediaStream.getVideoTracks().length===0)throw Error('EmulatorJS todavía no dibuja vídeo.');}else{
if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Tu navegador no permite compartir pestañas.');mediaStream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:25},audio:true});mediaStream.getVideoTracks()[0]?.addEventListener('ended',()=>{stopPeer();setMessage('rtcmsg','La transmisión finalizó.')});}
setMessage('rtcmsg','Transmisión preparada. Creando enlace para J2...');refresh();await createOffer();}catch(e){setMessage('rtcmsg','Captura falló: '+shortError(e),true)}}
async function connectGuest(){if(role!==2||!room?.ready1||!room?.ready2)return;try{await sendSignal('request','connect');setMessage('rtcmsg','Solicitando conexión al anfitrión...')}catch(e){setMessage('rtcmsg',shortError(e),true)}}
function sendButton(button,down){if(!allowedButtons.has(button))return false;if(role!==2||!channel||channel.readyState!=='open')return false;try{channel.send(JSON.stringify({type:'button',button,down}));return true}catch(e){setMessage('padmsg',shortError(e),true);return false}}
for(const button of document.querySelectorAll('[data-button]')){const name=button.dataset.button;const release=()=>{button.classList.remove('down');buttonHeld.delete(name);sendButton(name,false)};button.addEventListener('pointerdown',e=>{if(e.cancelable)e.preventDefault();button.setPointerCapture?.(e.pointerId);button.classList.add('down');buttonHeld.add(name);sendButton(name,true)});button.addEventListener('pointerup',release);button.addEventListener('pointercancel',release);button.addEventListener('lostpointercapture',release)}
window.addEventListener('keydown',e=>{if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.ctrlKey||e.altKey||e.metaKey)return;const name=keys[e.key];if(!name||e.repeat||role!==2)return;e.preventDefault();buttonHeld.add(name);sendButton(name,true)});
window.addEventListener('keyup',e=>{const name=keys[e.key];if(!name||role!==2||!buttonHeld.has(name))return;e.preventDefault();buttonHeld.delete(name);sendButton(name,false)});
window.addEventListener('blur',()=>{for(const b of buttonHeld)sendButton(b,false);buttonHeld.clear()});
window.addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==$('emuframe').contentWindow||event.data?.scope!=='fm2-emulator')return;const m=event.data;setMessage('emumsg',m.text,m.type==='error');});
$('loginform').addEventListener('submit',async e=>{e.preventDefault();try{await signInWithEmailAndPassword(auth,$('email').value.trim(),$('password').value);setMessage('authmsg','Sesión iniciada correctamente.')}catch(err){setMessage('authmsg',shortError(err),true)}});
$('register').addEventListener('click',async()=>{try{const r=await createUserWithEmailAndPassword(auth,$('email').value.trim(),$('password').value);await updateProfile(r.user,{displayName:personName()}).catch(()=>{});setMessage('authmsg','Cuenta creada correctamente.')}catch(e){setMessage('authmsg',shortError(e),true)}});
$('logout').addEventListener('click',async()=>{if(roomCode)await leaveRoom();await signOut(auth).catch(e=>setMessage('authmsg',shortError(e),true))});
$('savedb').addEventListener('click',connectDatabase);$('create').addEventListener('click',createRoom);$('join').addEventListener('click',joinRoom);$('ready').addEventListener('click',setReady);$('leave').addEventListener('click',leaveRoom);
$('copycode').addEventListener('click',()=>{void navigator.clipboard.writeText(roomCode).then(()=>setMessage('roommsg','Código copiado.')).catch(()=>setMessage('roommsg','Copia el código que aparece arriba.'))});
$('startemu').addEventListener('click',()=>{if(role!==1)return;const file=$('romfile').files?.[0],bios=$('biosfile').files?.[0];if(!file){setMessage('emumsg','Selecciona el BIN o ZIP local de tu juego.',true);return}if(!/\.(bin|zip|chd|pbp|iso|img)$/i.test(file.name)){setMessage('emumsg','Formato no admitido para esta prueba.',true);return}if(emuBooted){setMessage('emumsg','El emulador ya está cargado. Recarga la página para cambiar de disco.',true);return}
const frame=$('emuframe');frame.contentWindow?.postMessage({scope:'fm2-pvp',type:'boot',game:file,bios:bios||null},location.origin);emuBooted=true;refresh();setMessage('emumsg','Enviando disco local al emulador (no a Firebase).')});
$('capturecanvas').addEventListener('click',()=>void startScreen(true));$('capturescreen').addEventListener('click',()=>void startScreen(false));$('connectguest').addEventListener('click',connectGuest);$('disconnect').addEventListener('click',()=>{stopPeer();setMessage('rtcmsg','Conexión detenida.')});
onAuthStateChanged(auth,next=>{if(!next&&roomCode)void resetRoomLocal();user=next;refresh();if(user&&$('nickname').value==='')$('nickname').value=(user.displayName||user.email.split('@')[0]||'Duelista').slice(0,24)});
$('databaseurl').value=localStorage.getItem('fm2_online_rtdb_url')||'';if($('databaseurl').value)connectDatabase();refresh();
