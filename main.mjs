// FM2 Online · Prototipo 0.1. SDK web Firebase 13.4.0 (ES Modules CDN).
// Firebase config is public client-side configuration, NOT an admin credential.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, sendPasswordResetEmail,
  sendEmailVerification, updateProfile
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore, doc, setDoc, getDoc, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const firebaseConfig = {
  apiKey: 'AIzaSyC6ZQkSyxKz2o79vHVKd0gRPyG0g7oDuMc',
  authDomain: 'fm2-online.firebaseapp.com',
  projectId: 'fm2-online',
  storageBucket: 'fm2-online.firebasestorage.app',
  messagingSenderId: '55708824209',
  appId: '1:55708824209:web:ae5d7ad043ddb9dbdc4530'
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
auth.languageCode = 'es';

const $ = (id) => document.getElementById(id);
const formatTime = (ts) => ts?.toDate?.().toLocaleString('es-CR') ?? 'fecha no disponible';
const CARD_BYTES = 128 * 1024; // Raw PlayStation memory card, exactly 128 KiB
let mode = 'login';
let busy = false;
let slotInfo = null;
let currentUser = null;

function notify(message, kind = 'ok') {
  const box = $('notice');
  box.textContent = message;
  box.className = `notice ${kind}`;
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function friendlyError(err) {
  const errors = {
    'auth/email-already-in-use': 'Ese correo ya tiene una cuenta. Utiliza Iniciar sesión.',
    'auth/invalid-email': 'El correo electrónico no tiene un formato válido.',
    'auth/weak-password': 'La contraseña no cumple los requisitos de seguridad de Firebase.',
    'auth/invalid-credential': 'Correo o contraseña incorrectos.',
    'auth/too-many-requests': 'Se han realizado demasiados intentos. Inténtalo más tarde.',
    'auth/network-request-failed': 'No hay conexión con Firebase. Verifica tu Internet.',
    'auth/unauthorized-domain': 'Debes agregar el dominio de esta página a Authentication → Configuración → Dominios autorizados.',
    'permission-denied': 'Firestore rechazó el acceso. Revisa las reglas publicadas para players/{uid}/saves/{slot}.',
    'unavailable': 'Firestore no está disponible temporalmente. Inténtalo más tarde.',
    'resource-exhausted': 'Firestore ha alcanzado una cuota del plan gratuito.'
  };
  return errors[err?.code] || `Ocurrió un error (${err?.code || err?.message || 'desconocido'}).`;
}
function setBusy(isBusy) {
  busy = isBusy;
  for (const id of ['auth-submit', 'reset-password', 'signout', 'verify-email', 'upload-save']) {
    $(id).disabled = isBusy;
  }
  $('download-save').disabled = isBusy || !slotInfo;
}
function useMode(next) {
  mode = next;
  $('mode-login').classList.toggle('selected', mode === 'login');
  $('mode-register').classList.toggle('selected', mode === 'register');
  $('mode-login').setAttribute('aria-pressed', String(mode === 'login'));
  $('mode-register').setAttribute('aria-pressed', String(mode === 'register'));
  $('nickname-wrap').classList.toggle('hidden', mode !== 'register');
  $('nickname').required = mode === 'register';
  $('password').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  $('auth-submit').textContent = mode === 'register' ? 'Crear cuenta de duelista' : 'Entrar a FM2 Online';
}
$('mode-login').addEventListener('click', () => useMode('login'));
$('mode-register').addEventListener('click', () => useMode('register'));

$('auth-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const email = $('email').value.trim();
  const password = $('password').value;
  const nickname = $('nickname').value.trim();
  if (mode === 'register' && (nickname.length < 3 || nickname.length > 24)) {
    notify('Tu nombre de duelista debe tener entre 3 y 24 caracteres.', 'error'); return;
  }
  setBusy(true);
  try {
    if (mode === 'register') {
      const { user } = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(user, { displayName: nickname });
      await setDoc(doc(db, 'players', user.uid), {
        uid: user.uid, email: user.email, nickname, createdAt: serverTimestamp()
      }, { merge: true });
      try { await sendEmailVerification(user); }
      catch (verificationError) { console.warn('Email verification deferred:', verificationError?.code); }
      notify('Cuenta creada. Ya puedes subir tu Memory Card. Revisa tu correo para verificar la dirección.');
    } else {
      await signInWithEmailAndPassword(auth, email, password);
      notify('Sesión iniciada. Tu Memory Card privada está disponible.');
    }
    $('password').value = '';
  } catch (err) { notify(friendlyError(err), 'error'); }
  finally { setBusy(false); }
});
$('reset-password').addEventListener('click', async () => {
  const email = $('email').value.trim();
  if (!email) { notify('Escribe primero tu correo electrónico.', 'error'); return; }
  setBusy(true);
  try {
    await sendPasswordResetEmail(auth, email);
    notify('Si el correo tiene una cuenta, recibirás instrucciones de recuperación.');
  } catch (err) { notify(friendlyError(err), 'error'); }
  finally { setBusy(false); }
});
$('signout').addEventListener('click', async () => {
  setBusy(true);
  try { await signOut(auth); notify('Has cerrado sesión.'); }
  catch (err) { notify(friendlyError(err), 'error'); }
  finally { setBusy(false); }
});
$('verify-email').addEventListener('click', async () => {
  if (!currentUser) return;
  setBusy(true);
  try { await sendEmailVerification(currentUser); notify('Te enviamos un correo de verificación.'); }
  catch (err) { notify(friendlyError(err), 'error'); }
  finally { setBusy(false); }
});

function saveRef(slot) {
  if (!currentUser) throw new Error('Inicia sesión antes de guardar.');
  if (!['main', 'backup'].includes(slot)) throw new Error('Espacio inválido.');
  return doc(db, 'players', currentUser.uid, 'saves', slot);
}
async function refreshSlot() {
  if (!currentUser) return;
  const slot = $('save-slot').value;
  $('slot-title').textContent = 'Consultando Firestore…';
  $('slot-meta').textContent = '';
  $('download-save').disabled = true;
  try {
    const docSnap = await getDoc(saveRef(slot));
    if (!currentUser || slot !== $('save-slot').value) return;
    slotInfo = docSnap.exists() ? docSnap.data() : null;
    if (slotInfo) {
      $('slot-title').textContent = slotInfo.fileName || 'Memory Card';
      $('slot-meta').textContent = `${slotInfo.byteSize?.toLocaleString('es-CR') ?? '?'} bytes · Actualizado: ${formatTime(slotInfo.updatedAt)}`;
    } else {
      $('slot-title').textContent = 'Espacio vacío';
      $('slot-meta').textContent = 'Aún no hay una tarjeta guardada en este espacio.';
    }
    $('download-save').disabled = busy || !slotInfo;
  } catch (err) {
    slotInfo = null;
    $('slot-title').textContent = 'No fue posible consultar el guardado';
    notify(friendlyError(err), 'error');
  }
}
$('save-slot').addEventListener('change', refreshSlot);
$('card-file').addEventListener('change', () => {
  const file = $('card-file').files?.[0];
  $('selected-file').textContent = file ? `${file.name} · ${file.size.toLocaleString('es-CR')} bytes` : 'Ningún archivo seleccionado';
});

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }
  return btoa(binary);
}
function fromBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
async function gzip(bytes) {
  if (typeof CompressionStream === 'undefined') return { encoding: 'raw+b64', bytes };
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  // Only use compression if it actually saves space.
  return compressed.length < bytes.length ? { encoding: 'gzip+b64', bytes: compressed } : { encoding: 'raw+b64', bytes };
}
async function ungzip(bytes, encoding) {
  if (encoding === 'raw+b64') return bytes;
  if (encoding !== 'gzip+b64') throw new Error('Formato de guardado desconocido.');
  if (typeof DecompressionStream === 'undefined') throw new Error('Tu navegador no admite descompresión gzip.');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function sha256(bytes) {
  if (!crypto?.subtle) throw new Error('Abre la web mediante HTTPS o http://localhost para verificar integridad.');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('');
}
$('upload-save').addEventListener('click', async () => {
  if (busy || !currentUser) return;
  const file = $('card-file').files?.[0];
  if (!file) { notify('Selecciona primero el archivo de tu Memory Card.', 'error'); return; }
  if (file.size !== CARD_BYTES) {
    notify(`El archivo tiene ${file.size} bytes. Esta versión acepta únicamente Memory Cards de PS1 sin cabecera de 131.072 bytes.`, 'error'); return;
  }
  const slot = $('save-slot').value;
  if (slotInfo && !window.confirm(`¿Sobrescribir el espacio ${slot === 'main' ? 'Principal' : 'Respaldo'}? El archivo anterior dejará de estar disponible.`)) return;
  setBusy(true);
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const hash = await sha256(bytes);
    const packed = await gzip(bytes);
    const payload = {
      slot,
      fileName: file.name.slice(0, 120),
      byteSize: CARD_BYTES,
      sha256: hash,
      encoding: packed.encoding,
      data: toBase64(packed.bytes),
      updatedAt: serverTimestamp()
    };
    // Firestore Standard max document is 1 MiB; this payload is far smaller.
    await setDoc(saveRef(slot), payload);
    notify('Memory Card subida a Firestore. Se guardó únicamente en tu cuenta.');
    await refreshSlot();
  } catch (err) { notify(friendlyError(err), 'error'); }
  finally { setBusy(false); }
});
$('download-save').addEventListener('click', async () => {
  if (busy || !currentUser) return;
  setBusy(true);
  try {
    const snap = await getDoc(saveRef($('save-slot').value));
    if (!snap.exists()) throw new Error('No hay una tarjeta en ese espacio.');
    const saved = snap.data();
    const bytes = await ungzip(fromBase64(saved.data), saved.encoding);
    if (bytes.length !== CARD_BYTES) throw new Error('La tarjeta almacenada tiene un tamaño inválido.');
    if ((await sha256(bytes)) !== saved.sha256) throw new Error('La tarjeta no superó la verificación de integridad SHA-256.');
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = (saved.fileName || 'fm2_memory_card.mcd').replace(/[\\/:*?"<>|]/g, '_');
    link.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
    notify('Memory Card descargada y verificada correctamente.');
  } catch (err) { notify(friendlyError(err), 'error'); }
  finally { setBusy(false); }
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  slotInfo = null;
  $('auth-guest').classList.toggle('hidden', !!user);
  $('auth-user').classList.toggle('hidden', !user);
  $('locked-saves').classList.toggle('hidden', !!user);
  $('ready-saves').classList.toggle('hidden', !user);
  if (user) {
    $('user-display').textContent = user.displayName || 'Duelista';
    $('user-email').textContent = user.email || '';
    $('email-verification-status').textContent = user.emailVerified ? 'Correo verificado' : 'Correo pendiente de verificación';
    $('verify-email').classList.toggle('hidden', user.emailVerified);
    await refreshSlot();
  } else {
    $('card-file').value = '';
    $('selected-file').textContent = 'Ningún archivo seleccionado';
  }
});
