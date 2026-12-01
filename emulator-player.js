/* FM2 Online - PS1 anfitrión y mando remoto J2.
   La imagen del juego se sirve desde el mismo GitHub Pages.
   Los controles J2 se envían directamente al núcleo libretro de EmulatorJS.
   No modifica la ROM, el motor, los mazos ni los guardados. */
'use strict';
const GAME_URL = new URL('./game/FM2_V124_PSX.zip', document.baseURI).href;
const CORE_URL = 'https://cdn.emulatorjs.org/stable/data/';
// Índices oficiales de EmulatorJS (0-13); jugador 2 = puerto 1 de libretro.
const BUTTONS = Object.freeze({
  cross:0, circle:1, select:2, start:3,
  up:4, down:5, left:6, right:7,
  triangle:8, square:9, l1:10, r1:11, l2:12, r2:13
});
const held = new Set();
let booted = false;
const CARD_BYTES=131072;
let psxCard1=null,psxCard2=null,card1Inserted=false,card2Inserted=false;
function installCardsBeforeStart(){
  const gm=window.EJS_emulator?.gameManager;
  if(!gm?.FS)return;
  const fs=gm.FS;
  // PCSX ReARMed: second card is a regular 128 KiB file, separate from slot 1.
  fs.writeFile('/data/saves/pcsx-card2.mcd',psxCard2);
  card2Inserted=true;
  try{
    const firstPath=gm.getSaveFilePath();
    if(typeof firstPath==='string'&&firstPath.startsWith('/data/saves/')&&firstPath.endsWith('.srm')&&!firstPath.includes('..')){
      fs.writeFile(firstPath,psxCard1);card1Inserted=true;
    }
  }catch(e){console.warn('FM2: ruta de tarjeta J1 todavía no inicializada',e)}
}
function verifyCardsOnStart(){
  const gm=window.EJS_emulator?.gameManager;
  if(!gm?.FS||!card2Inserted||!gm.FS.analyzePath('/data/saves/pcsx-card2.mcd').exists)throw Error('La tarjeta del segundo jugador no se montó.');
  if(!card1Inserted){
    const firstPath=gm.getSaveFilePath();
    if(typeof firstPath!=='string'||!firstPath.startsWith('/data/saves/')||firstPath.includes('..'))throw Error('No se encontró la ruta de Memory Card J1.');
    gm.FS.writeFile(firstPath,psxCard1);
    gm.loadSaveFiles();
    card1Inserted=true;
  }
  // La tarjeta J2 ya se insertó antes de iniciar el núcleo PS1.
  tellParent('memory-ready','Memory Card 1 y 2 preparadas para Versus.');
}

function tellParent(type, text) {
  window.parent.postMessage({scope:'fm2-emulator',type,text},location.origin);
}
function releaseAll() {
  const emu = window.EJS_emulator;
  const manager = emu?.gameManager;
  if (manager?.simulateInput) {
    for (const name of held) {
      try { manager.simulateInput(1, BUTTONS[name], 0); } catch(e) { console.warn('FM2 J2: release',e); }
    }
  }
  held.clear();
}
function remoteButton(name, down) {
  if (!Object.prototype.hasOwnProperty.call(BUTTONS, name) || typeof down !== 'boolean') return;
  const emu = window.EJS_emulator;
  const manager = emu?.gameManager;
  if (!emu?.started || typeof manager?.simulateInput !== 'function') {
    tellParent('pad-error','El emulador de J1 todavía no ha iniciado.');
    return;
  }
  if (down === held.has(name)) return;
  try {
    // NO se generan KeyboardEvents sintéticos: estos podían ser ignorados por el núcleo.
    manager.simulateInput(1, BUTTONS[name], down ? 1 : 0);
    if (down) held.add(name); else held.delete(name);
    if (down) tellParent('pad-ack','Mando J2 recibido por el núcleo de PlayStation.');
  } catch (e) {
    tellParent('pad-error','Error enviando J2 al núcleo: '+(e?.message||e));
  }
}
function boot(data) {
  const a=data?.card1,b=data?.card2;
  if(!(a instanceof Uint8Array)||a.length!==CARD_BYTES||!(b instanceof Uint8Array)||b.length!==CARD_BYTES){
    tellParent('memory-error','Necesitas las dos Memory Cards completas de Firebase antes de iniciar FM2.');return;
  }
  psxCard1=new Uint8Array(a);psxCard2=new Uint8Array(b);

  if (booted) return;
  booted = true;
  try {
    window.EJS_player = '#game';
    window.EJS_core = 'psx';
    window.EJS_gameName = 'FM2_DUELO_ONLINE';
    window.EJS_gameUrl = GAME_URL;
    window.EJS_pathtodata = CORE_URL;
    window.EJS_color = '#00ffdf';
    window.EJS_backgroundColor = '#000000';
    window.EJS_language = 'es-ES';
    window.EJS_disableCue = false;
    window.EJS_startOnLoaded = true;
    window.EJS_coreOpts = { pcsx_rearmed_memcard2: 'shared' };
    window.EJS_ready = () => {
      window.EJS_emulator?.on('saveDatabaseLoaded',installCardsBeforeStart);
    };
    window.EJS_onGameStart = () => {
      try{verifyCardsOnStart()}catch(e){tellParent('memory-error','No se pudieron cargar las dos Memory Cards: '+(e?.message||e));return;}
      // RETRO_DEVICE_JOYPAD = 1. Activa explícitamente el puerto de jugador 2.
      try { window.EJS_emulator?.gameManager?.setControllerPortDevice?.(1, 1); }
      catch (e) { console.warn('FM2: no se pudo fijar puerto J2', e); }
      tellParent('ready','FM2 iniciado. Entra a Versus dentro del juego.');
    };
    window.EJS_onExit = () => { releaseAll(); tellParent('exit','Se cerró el juego de J1.'); };
    const helper = document.getElementById('help');
    if (helper) helper.hidden = true;
    const script = document.createElement('script');
    script.src = CORE_URL + 'loader.js';
    script.async = true;
    script.onerror = () => { booted = false; tellParent('error','No se pudo cargar EmulatorJS desde el servidor.'); };
    document.head.appendChild(script);
    tellParent('boot','Cargando FM2 desde el servidor, sin seleccionar archivos.');
  } catch (e) {
    booted = false;
    tellParent('error','No se pudo iniciar la PlayStation: '+(e?.message||e));
  }
}
window.addEventListener('message', (event) => {
  if (event.origin !== location.origin || event.source !== window.parent || event.data?.scope !== 'fm2-pvp') return;
  const data = event.data;
  if (data.type === 'button') remoteButton(data.name, data.down);
  else if (data.type === 'release-all') releaseAll();
  else if (data.type === 'boot') boot(data);
});
window.addEventListener('pagehide', releaseAll);
tellParent('frame-ready','Panel del emulador listo.');
