/* FM2 Online · Historia V124 · carga directa del juego hospedado en GitHub Pages.
   El BIN/CUE está empaquetado en un único ZIP dentro de /game, mismo origen.
   No utiliza localhost, selector de disco ni servicios de Firebase. */
(()=>{
  'use strict';
  const GAME_URL = new URL('./game/FM2_V124_PSX.zip', document.baseURI).href;
  const SIZE = 67540736;
  const CDN='https://cdn.emulatorjs.org/stable/data/';
  const el=id=>document.getElementById(id);
  const state=el('state'), label=el('state-text'), overlay=el('loading-overlay');
  const setStatus=(msg,error=false)=>{label.textContent=msg;state.classList.toggle('error',error)};
  const hint=msg=>{el('loading-message').textContent=msg};
  const fail=msg=>{setStatus('No se pudo iniciar FM2',true);hint(msg);el('detail').textContent=msg};
  el('reload').addEventListener('click',()=>location.reload());
  el('fullscreen').addEventListener('click',async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await el('screen').requestFullscreen()}
    catch(_){setStatus('El navegador bloqueó la pantalla completa',true)}
  });
  async function init(){
    setStatus('Comprobando FM2 V124 en el servidor…');
    hint('Buscando el disco en FM2 Online…');
    let response;
    try{response=await fetch(GAME_URL,{method:'HEAD',cache:'no-store'});}catch(err){fail('No se pudo acceder al servidor del juego: '+err.message);return;}
    if(!response.ok){fail('FM2 V124 no está publicado en el servidor (HTTP '+response.status+').');return;}
    const advertised=Number(response.headers.get('content-length')||0);
    if(advertised&&advertised!==SIZE){fail('La imagen del servidor no coincide con la versión V124 esperada. Se detuvo para evitar cargar una versión incorrecta.');return;}
    setStatus('Descargando FM2 V124…');
    hint('Descargando '+(SIZE/1048576).toFixed(1)+' MB de juego. Después se preparará la PlayStation.');
    window.EJS_player='#game';
    window.EJS_core='psx'; // pcsx_rearmed con HLE si no hay BIOS compatible
    window.EJS_gameName='FM2_V124_HISTORIA';
    window.EJS_gameUrl=GAME_URL;
    window.EJS_pathtodata=CDN;
    window.EJS_color='#00ffdf';
    window.EJS_backgroundColor='#000000';
    window.EJS_startOnLoaded=true;
    window.EJS_disableCue=false;
    window.EJS_language='es-ES';
    window.EJS_ready=()=>{overlay.hidden=true;setStatus('Emulador listo · preparando partida')};
    window.EJS_onGameStart=()=>{overlay.hidden=true;setStatus('FM2 Historia iniciado')};
    const script=document.createElement('script');
    script.src=CDN+'loader.js';script.async=true;
    script.onerror=()=>fail('No se pudo cargar EmulatorJS desde su servidor.');
    document.head.appendChild(script);
  }
  init().catch(e=>fail(e?.message||String(e)));
})();
