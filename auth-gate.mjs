/* FM2 Online - autenticacion obligatoria antes de cargar el juego.
   No altera la ROM, el emulador, el guardado ni el PvP.
   Mantiene el login/registro existente en index.html. */
import { initializeApp, getApp, getApps } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';

const firebaseConfig = {
  apiKey: 'AIzaSyC6ZQkSyxKz2o79vHVKd0gRPyG0g7oDuMc',
  authDomain: 'fm2-online.firebaseapp.com',
  projectId: 'fm2-online',
  storageBucket: 'fm2-online.firebasestorage.app',
  messagingSenderId: '55708824209',
  appId: '1:55708824209:web:ae5d7ad043ddb9dbdc4530'
};
const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const $ = id => document.getElementById(id);
const onHome = Boolean($('open-account'));
let gameLoaded = false;
let prompted = false;

function status(message) {
  if ($('state-text')) $('state-text').textContent = message;
  if ($('loading-message')) $('loading-message').textContent = message;
}
function loginRequired() {
  if (!onHome) {
    // historia.html no contiene formulario: se abre el login real de Inicio.
    window.location.replace('./index.html?acceso=1');
    return;
  }
  status('Inicia sesión o crea tu cuenta para jugar');
  const overlay = $('loading-overlay');
  if (overlay) {
    overlay.hidden = false;
    let btn = $('open-login-from-game');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'open-login-from-game';
      btn.type = 'button';
      btn.textContent = 'Iniciar sesión / Crear cuenta';
      btn.style.pointerEvents = 'auto'; // el overlay normalmente no recibe clics
      btn.style.background = '#00bda9';
      btn.style.borderColor = '#00ffdf';
      btn.style.color = '#062629';
      btn.style.fontWeight = '900';
      btn.style.marginTop = '12px';
      btn.addEventListener('click', () => $('open-account')?.click());
      overlay.appendChild(btn);
    }
  }
  $('reload')?.setAttribute('disabled', '');
  $('fullscreen')?.setAttribute('disabled', '');
  if (!prompted) {
    prompted = true;
    // Inicio ya tiene el registro y el inicio de sesion en el panel lateral.
    $('open-account')?.click();
    // Priorizar el formulario de acceso, no la pestaña de guardados.
    $('tab-account')?.click();
  }
}
function launch() {
  if (gameLoaded) return;
  gameLoaded = true;
  $('open-login-from-game')?.remove();
  if (onHome && prompted && $('account-drawer') && !$('account-drawer').hidden) {
    $('close-account')?.click();
  }
  $('reload')?.removeAttribute('disabled');
  $('fullscreen')?.removeAttribute('disabled');
  status('Preparando partida…');
  // Importar historia.mjs SOLO después de que Firebase confirme la sesión.
  // El juego no se descarga ni ejecuta antes de este punto.
  const script = document.createElement('script');
  script.type = 'module';
  script.src = './historia.mjs';
  script.onerror = () => status('No se pudo cargar el juego. Actualiza la página.');
  document.body.appendChild(script);
}

status('Comprobando cuenta…');
onAuthStateChanged(auth, user => {
  if (user) {
    launch();
  } else if (gameLoaded) {
    // Si el jugador cierra sesion, no puede continuar jugando en esa sesion.
    try { window.EJS_emulator?.gameManager?.saveSaveFiles?.(); } catch (_) {}
    window.location.reload();
  } else {
    loginRequired();
  }
}, error => {
  status('No se pudo verificar tu cuenta. Revisa tu conexión y recarga la página.');
  console.error('FM2: error de autenticación:', error);
});
