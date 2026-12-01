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
function boot() {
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
    window.EJS_onGameStart = () => {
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
  else if (data.type === 'boot') boot();
});
window.addEventListener('pagehide', releaseAll);
tellParent('frame-ready','Panel del emulador listo.');
