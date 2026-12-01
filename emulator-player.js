// Iframe con mismo origen que pvp.html. El juego NO se envía al servidor.
// Player 2 keys are deliberately unique from the standard P1 keys.
'use strict';
let booted=false;
const keys2={up:'i',down:'k',left:'j',right:'l',cross:'g',circle:'f',square:'t',triangle:'h',select:'u',start:'p',l1:'y',r1:'o',l2:'n',r2:'m'};
function tellParent(type,text){window.parent.postMessage({scope:'fm2-emulator',type,text},location.origin);}
function mappedControls(){const p1={0:{value:'x'},1:{value:'s'},2:{value:'v'},3:{value:'enter'},4:{value:'up arrow'},5:{value:'down arrow'},6:{value:'left arrow'},7:{value:'right arrow'},8:{value:'z'},9:{value:'a'},10:{value:'q'},11:{value:'e'}};const p2={0:{value:'g'},1:{value:'t'},2:{value:'u'},3:{value:'p'},4:{value:'i'},5:{value:'k'},6:{value:'j'},7:{value:'l'},8:{value:'f'},9:{value:'h'},10:{value:'y'},11:{value:'o'},12:{value:'n'},13:{value:'m'}};return {0:p1,1:p2};}
function dispatchRemoteButton(name,pressed){const key=keys2[name];if(!key)return;const opts={key,code:'Key'+key.toUpperCase(),bubbles:true,cancelable:true,repeat:false};const e=new KeyboardEvent(pressed?'keydown':'keyup',opts);const code=key.toUpperCase().charCodeAt(0);for(const prop of ['keyCode','which']){try{Object.defineProperty(e,prop,{get:()=>code});}catch(_){}}
// EmulatorJS uses browser keyboard listeners. Synthetic events remain experimental.
try{const target=document.querySelector('#game canvas')||document;target.dispatchEvent(e);}catch(err){tellParent('error','No se pudo inyectar mando remoto: '+err.message);}}
window.addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==parent||!event.data||event.data.scope!=='fm2-pvp')return;const p=event.data;if(p.type==='button'){dispatchRemoteButton(p.name,p.down===true);return;}
if(p.type!=='boot'||booted)return;
if(!(p.game instanceof File)||p.game.size<1024){tellParent('error','Selecciona un disco local válido.');return;}
booted=true;
try{
window.EJS_player='#game';window.EJS_core='psx';window.EJS_gameName='FM2 LOCAL';
window.EJS_gameUrl=p.game;window.EJS_biosUrl=p.bios instanceof File?p.bios:undefined;
window.EJS_pathtodata='https://cdn.emulatorjs.org/stable/data/';
window.EJS_color='#00ffdf';window.EJS_startOnLoaded=false;
window.EJS_defaultControls=mappedControls();
// No external ROM URL, no netplay server service, no proprietary disc in repository.
document.getElementById('help').remove();
const s=document.createElement('script');s.src='https://cdn.emulatorjs.org/stable/data/loader.js';s.async=true;s.onload=()=>tellParent('loader','EmulatorJS cargado. Pulsa Play cuando esté disponible.');s.onerror=()=>tellParent('error','No se pudo descargar el núcleo desde EmulatorJS CDN.');document.head.appendChild(s);tellParent('boot','Cargando EmulatorJS con disco local ('+Math.round(p.game.size/1048576)+' MiB).');
}catch(err){booted=false;tellParent('error',err.message);}
});
