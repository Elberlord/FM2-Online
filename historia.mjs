/* FM2 Online · Historia · teclado / mando USB-Bluetooth / guardado en Firestore.
   No modifica la imagen del juego, su lógica ni los archivos del PvP.
   La Memory Card del emulador se conserva localmente y se respalda en la nube
   al detectarse cambios y cuando el jugador pulsa Guardar en la nube. */
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {getAuth, onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {getFirestore, doc, getDoc, setDoc, serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const config={
  apiKey:'AIzaSyC6ZQkSyxKz2o79vHVKd0gRPyG0g7oDuMc',
  authDomain:'fm2-online.firebaseapp.com',
  projectId:'fm2-online',
  storageBucket:'fm2-online.firebasestorage.app',
  messagingSenderId:'55708824209',
  appId:'1:55708824209:web:ae5d7ad043ddb9dbdc4530'
};
const app=initializeApp(config);
const auth=getAuth(app);
const db=getFirestore(app);
const $=id=>document.getElementById(id);
const GAME_URL=new URL('./game/FM2_V124_PSX.zip',document.baseURI).href;
const GAME_BYTES=67540736;
const CARD_BYTES=128*1024;
const CDN='https://cdn.emulatorjs.org/stable/data/';
const $state=$('state'),$label=$('state-text'),$overlay=$('loading-overlay');
let accountUid=null,cloudEnabled=false,remoteSave=null,remoteHash='',restored=false;
let emulatorStarted=false,lastCloudHash='',uploading=false,pendingBytes=null, manualRequested=false;

function status(message,error=false){$label.textContent=message;$state.classList.toggle('error',error)}
function detail(message,error=false){$('detail').textContent=message||'';$('detail').classList.toggle('error',error)}
function cloud(message){$('cloud-status').textContent=message}
function loadText(message){$('loading-message').textContent=message}
function fail(message){status('Error al cargar FM2',true);loadText(message);detail(message,true)}
function saveRef(uid){return doc(db,'players',uid,'saves','story')}
function encode64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192){s+=String.fromCharCode(...bytes.subarray(i,i+8192))}return btoa(s)}
function decode64(data){const s=atob(data);const bytes=new Uint8Array(s.length);for(let i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);return bytes}
async function sha256(bytes){const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));return Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')}
function isCard(bytes){return bytes instanceof Uint8Array&&bytes.byteLength===CARD_BYTES}
function shortError(error){return error?.code||error?.message||String(error)}

async function prepareCloud(){
  const current=await Promise.race([new Promise(resolve=>{
    let off=()=>{};
    off=onAuthStateChanged(auth,u=>{off();resolve(u)},()=>{off();resolve(null)});
  }), new Promise(resolve=>setTimeout(()=>resolve(null),7000))]);
  accountUid=current?.uid||null;
  if(!accountUid){cloud('Sin cuenta · guardado local');return}
  cloud('Buscando partida en Firebase…');
  try{
    const snap=await Promise.race([
      getDoc(saveRef(accountUid)),
      new Promise((_,reject)=>setTimeout(()=>reject(Error('Firebase tardó demasiado')),8000))
    ]);
    if(snap.exists()){
      const v=snap.data();
      if(v.encoding!=='raw+b64'||v.byteSize!==CARD_BYTES||typeof v.data!=='string')throw Error('Formato de Memory Card incompatible');
      const bytes=decode64(v.data);
      if(!isCard(bytes)||await sha256(bytes)!==v.sha256)throw Error('No coincide la integridad del guardado');
      remoteSave=bytes;
      remoteHash=v.sha256;
      lastCloudHash=v.sha256;
      cloud('Partida de Firebase preparada');
    }else{
      cloud('Firebase conectado · partida nueva');
    }
    cloudEnabled=true;
  }catch(err){
    cloudEnabled=false;
    cloud('Firebase no disponible · guardado local');
    console.warn('FM2 · No se pudo recuperar la partida de Firebase:',err);
    detail('La nube no está disponible. El juego puede guardar localmente; no se sobrescribirá ninguna partida remota.',true);
  }
}

// El Gamepad API detecta mandos ya emparejados por Bluetooth o conectados por USB.
function gamepadStatus(){
  const available=typeof navigator.getGamepads==='function'?Array.from(navigator.getGamepads()||[]).filter(Boolean):[];
  $('controller-status').textContent=available.length
    ?'Teclado · Mando conectado: '+available[0].id.slice(0,34)
    :'Teclado listo · Mando no conectado';
}
window.addEventListener('gamepadconnected',gamepadStatus);
window.addEventListener('gamepaddisconnected',gamepadStatus);
window.addEventListener('focus',gamepadStatus);
gamepadStatus();
$('reload').addEventListener('click',()=>location.reload());
$('fullscreen').addEventListener('click',async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await $('screen').requestFullscreen()}
  catch{status('El navegador no permitió pantalla completa',true)}
});

function getManager(){return window.EJS_emulator?.gameManager||null}
function gamePath(gm){
  const path=gm?.getSaveFilePath?.();
  if(typeof path!=='string'||!path.startsWith('/data/saves/')||path.includes('..'))throw Error('Ruta de Memory Card inválida');
  return path;
}
function insertSave(){
  const gm=getManager();
  if(!gm||!remoteSave||restored)return;
  const path=gamePath(gm);
  // Solo escribimos dentro del sistema de archivos de la Memory Card montado por EmulatorJS.
  gm.FS.writeFile(path,remoteSave);
  restored=true;
  cloud('Partida recuperada de Firebase');
}
function storageMounted(){
  if(!remoteSave)return;
  try{insertSave()}catch(e){console.warn('FM2: carga diferida de tarjeta',e)}
}
function gameStarted(){
  emulatorStarted=true;
  if(remoteSave&&!restored){
    try{insertSave()}catch(err){
      cloudEnabled=false;
      cloud('No se pudo cargar la partida remota');
      detail('Tu partida de Firebase está intacta, pero no pudo cargarse en este emulador: '+shortError(err),true);
      return;
    }
  }
  if(remoteSave&&restored){
    try{getManager().loadSaveFiles()}catch(err){
      cloudEnabled=false;
      cloud('Error al actualizar Memory Card');
      detail('No se pudo activar el guardado remoto. No se sobrescribirá Firebase.',true);
      return;
    }
  }
  $('save-cloud').disabled=!cloudEnabled;
  $overlay.hidden=true;
  status('Juego iniciado');
}

async function uploadLoop(){
  if(uploading)return;
  uploading=true;
  try{
    while(pendingBytes){
      const bytes=pendingBytes;
      pendingBytes=null;
      if(!cloudEnabled||!accountUid||auth.currentUser?.uid!==accountUid)break;
      if(!isCard(bytes)){
        cloud('Memory Card de tamaño incompatible');
        continue;
      }
      const hash=await sha256(bytes);
      if(hash===lastCloudHash){
        if(manualRequested)cloud('Partida ya está guardada');
        manualRequested=false;
        continue;
      }
      try{
        cloud('Guardando partida en Firebase…');
        await setDoc(saveRef(accountUid),{
          slot:'story',fileName:'fm2_historia.srm',byteSize:CARD_BYTES,
          encoding:'raw+b64',sha256:hash,data:encode64(bytes),updatedAt:serverTimestamp()
        });
        lastCloudHash=hash;
        manualRequested=false;
        cloud('Partida guardada en Firebase');
      }catch(err){
        console.error('FM2: error al guardar en Firebase',err);
        cloud('Error al guardar en Firebase');
        detail('No se guardó en la nube: '+shortError(err),true);
        pendingBytes=null;
        break;
      }
    }
  }finally{uploading=false}
}
function onSaveFile(raw){
  if(!cloudEnabled||!accountUid||auth.currentUser?.uid!==accountUid)return;
  if(!(raw instanceof Uint8Array)&&!(raw instanceof ArrayBuffer))return;
  pendingBytes=raw instanceof Uint8Array?new Uint8Array(raw):new Uint8Array(raw.slice(0));
  void uploadLoop();
}
$('save-cloud').addEventListener('click',()=>{
  if(!emulatorStarted||!cloudEnabled||!accountUid)return;
  try{
    manualRequested=true;
    getManager().saveSaveFiles();
  }catch(err){detail('No se pudo leer la Memory Card: '+shortError(err),true)}
});
window.addEventListener('pagehide',()=>{
  if(emulatorStarted&&cloudEnabled)try{getManager()?.saveSaveFiles()}catch{}
});

async function init(){
  status('Comprobando juego…');
  loadText('Preparando FM2 Online…');
  // Evita iniciar una partida antes de consultar el guardado de esta cuenta.
  await prepareCloud();
  let response;
  try{response=await fetch(GAME_URL,{method:'HEAD',cache:'no-store'})}
  catch(err){fail('El archivo del juego no es accesible: '+shortError(err));return}
  if(!response.ok){fail('No se encontró el juego (HTTP '+response.status+').');return}
  const advertised=Number(response.headers.get('content-length')||0);
  if(advertised&&advertised!==GAME_BYTES){fail('El archivo del juego no coincide con el tamaño esperado.');return}
  status('Descargando juego…');
  loadText('Descargando el juego. La primera carga puede tardar.');
  window.EJS_player='#game';
  window.EJS_core='psx';
  window.EJS_gameName='FM2_HISTORIA';
  window.EJS_gameUrl=GAME_URL;
  window.EJS_pathtodata=CDN;
  window.EJS_color='#00ffdf';
  window.EJS_backgroundColor='#000000';
  window.EJS_language='es-ES';
  window.EJS_disableCue=false;
  window.EJS_startOnLoaded=false;
  window.EJS_fixedSaveInterval=60000;
  // Se engancha la carga de la tarjeta ANTES de que EmulatorJS arranque el núcleo.
  window.EJS_ready=()=>{
    const emu=window.EJS_emulator;
    if(!emu){fail('Emulador no disponible.');return}
    emu.on('saveDatabaseLoaded',storageMounted);
    emu.on('saveSaveFiles',onSaveFile);
    // La pantalla del juego inicia automáticamente, sin pulsar un botón externo.
    const start=document.querySelector('#game .ejs_start_button');
    if(start)start.click();
    else {detail('Pulsa Iniciar en la pantalla del emulador.');$overlay.hidden=true}
  };
  window.EJS_onGameStart=gameStarted;
  const script=document.createElement('script');
  script.src=CDN+'loader.js';
  script.async=true;
  script.onerror=()=>fail('No se pudo cargar el núcleo de PlayStation desde EmulatorJS.');
  document.head.appendChild(script);
}
init().catch(e=>fail(shortError(e)));
