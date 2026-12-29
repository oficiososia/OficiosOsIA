// El .env de clientes, guardado cifrado para abrirlo desde cualquier dispositivo con una contraseña.
// Se cifra y se descifra aquí, en el navegador (Web Crypto): AES-256-GCM con una clave que sale de la
// contraseña (PBKDF2-SHA256, 600.000 vueltas, sal aleatoria). Al servidor solo llega el sobre
// (/api/credenciales); la contraseña y las claves de los clientes, nunca. Abierto, vive como el
// cargado de un archivo: en la memoria de esta pestaña, y al recargar hay que abrirlo otra vez.
import { alCambiarEnv, alLeerArchivoEnv, cargarEnv, envCargado } from './credenciales.js';
import { api, escapar } from './util.js';

export const ITERACIONES = 600_000;
export const MIN_CONTRASENA = 12;

const codificar = new TextEncoder();
const asociado = (usuario) => codificar.encode(`oficiososia-env:${usuario}`);
function aB64(bytes) {
  const v = new Uint8Array(bytes);
  let binario = '';
  for (let i = 0; i < v.length; i += 0x8000) binario += String.fromCharCode(...v.subarray(i, i + 0x8000));
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const deB64 = (texto) => Uint8Array.from(atob(String(texto).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function derivar(contrasena, sal, iteraciones) {
  const base = await crypto.subtle.importKey('raw', codificar.encode(contrasena.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteraciones }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function cifrarEnv(texto, contrasena, usuario) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const datos = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: asociado(usuario) }, await derivar(contrasena, sal, ITERACIONES), codificar.encode(texto));
  return { v: 1, iter: ITERACIONES, sal: aB64(sal), iv: aB64(iv), datos: aB64(datos) };
}

export async function descifrarEnv(sobre, contrasena, usuario) {
  const clave = await derivar(contrasena, deB64(sobre.sal), sobre.iter);
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(sobre.iv), additionalData: asociado(usuario) }, clave, deB64(sobre.datos)));
  } catch {
    throw new Error('Contraseña incorrecta.');
  }
}

// ── Interfaz ──

let guardado = null; // { usuario, disponible, sobre, guardado } del servidor
let leyendo = null;
let ofrecido = false; // el aviso de abrirlo sale solo una vez por carga de página
let dialogo;
let alEnviar = null;

const leer = () => (leyendo ||= api('/api/credenciales').then((r) => { guardado = r; pintarBotones(); return r; }).catch((error) => { leyendo = null; throw error; }));

function pintarBotones() {
  document.querySelectorAll('[data-env-guardado]').forEach((b) => { b.hidden = !guardado?.sobre || envCargado(); });
}

const campo = (nombre, etiqueta, auto) => `<label class="campo">${etiqueta}<input type="password" name="${nombre}" autocomplete="${auto}" required${auto === 'new-password' ? ` minlength="${MIN_CONTRASENA}"` : ''}></label>`;

function abrirDialogo(titulo, cuerpo, pie, enviar) {
  dialogo.querySelector('[data-titulo]').textContent = titulo;
  dialogo.querySelector('[data-cuerpo]').innerHTML = `${cuerpo}<p class="error" data-error-env role="alert" hidden></p>`;
  dialogo.querySelector('[data-pie]').innerHTML = pie;
  alEnviar = enviar;
  if (!dialogo.open) dialogo.showModal();
  dialogo.querySelector('input')?.focus();
}

function pedirApertura() {
  if (dialogo.open) return;
  const fecha = guardado.guardado ? ` Guardado el ${escapar(new Date(guardado.guardado).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }))}.` : '';
  abrirDialogo('Abrir tu .env', `<p class="dialogo__nota">Escribe la contraseña con la que lo guardaste.${fecha}</p>
    ${campo('actual', 'Contraseña', 'current-password')}
    <p class="dialogo__nota">Si no la recuerdas, carga otra vez el archivo .env y ponle una nueva.</p>`,
  `<button type="button" class="boton-texto dialogo__borrar" data-borrar-env>Borrar lo guardado</button>
    <button type="button" class="btn btn--ghost" data-cerrar>Ahora no</button>
    <button type="submit" class="btn btn--amber">Abrir</button>`,
  async (datos) => {
    const texto = await descifrarEnv(guardado.sobre, String(datos.get('actual')), guardado.usuario);
    dialogo.close();
    cargarEnv(texto, '.env guardado');
  });
}

async function ofrecerGuardar({ texto }) {
  let estado;
  try { estado = await leer(); } catch { return; } // sin servidor, el .env sigue cargado en esta pestaña
  if (!estado.disponible || dialogo.open) return;
  abrirDialogo(estado.sobre ? '¿Actualizar tu .env guardado?' : '¿Guardarlo para tus otros dispositivos?',
    `<p class="dialogo__nota">Ya está cargado en esta pestaña. ${estado.sobre ? 'Si lo guardas, sustituye al que tenías.' : 'Si lo guardas, en cualquier dispositivo lo abres con esta contraseña, sin el archivo.'} Se cifra en tu navegador: nadie puede leerlo sin ella.</p>
    ${campo('nueva', `Contraseña (${MIN_CONTRASENA} caracteres o más)`, 'new-password')}
    ${campo('repetir', 'Repite la contraseña', 'new-password')}
    <p class="dialogo__nota">Que no sea la del panel. No se puede recuperar: si la olvidas, tendrás que cargar el archivo otra vez.</p>`,
    `<button type="button" class="btn btn--ghost" data-cerrar>Ahora no</button>
    <button type="submit" class="btn btn--amber">Guardar cifrado</button>`,
    async (datos) => {
      const nueva = String(datos.get('nueva') || '');
      if (nueva.length < MIN_CONTRASENA) throw new Error(`La contraseña necesita al menos ${MIN_CONTRASENA} caracteres.`);
      if (nueva !== datos.get('repetir')) throw new Error('Las dos contraseñas no coinciden.');
      const sobre = await cifrarEnv(texto, nueva, estado.usuario);
      const r = await api('/api/credenciales', { method: 'PUT', body: { sobre } });
      guardado = { ...estado, sobre, guardado: r.guardado };
      leyendo = Promise.resolve(guardado);
      pintarBotones();
      dialogo.close();
    });
}

// Al entrar en una vista que usa el .env: si hay uno guardado y ninguno cargado, se ofrece abrirlo.
export async function ofrecerEnvGuardado() {
  if (envCargado()) return;
  try { await leer(); } catch { return; }
  if (!guardado.sobre || envCargado() || ofrecido) return;
  ofrecido = true;
  pedirApertura();
}

export function iniciarEnvCifrado() {
  dialogo = document.querySelector('[data-dialogo-env]');
  const form = dialogo.querySelector('form');
  const enviarFormulario = async (accion, boton) => {
    const error = dialogo.querySelector('[data-error-env]');
    error.hidden = true;
    boton.disabled = true;
    try { await accion(); } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
    } finally { boton.disabled = false; }
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const datos = new FormData(form);
    enviarFormulario(() => alEnviar(datos), form.querySelector('[type="submit"]'));
  });
  dialogo.addEventListener('click', (e) => {
    if (e.target.closest('[data-cerrar]')) dialogo.close();
    const borrar = e.target.closest('[data-borrar-env]');
    if (borrar && confirm('¿Borrar el .env guardado? Tendrás que cargar el archivo otra vez en cada dispositivo.')) {
      enviarFormulario(async () => {
        await api('/api/credenciales', { method: 'DELETE' });
        guardado = { ...guardado, sobre: null, guardado: null };
        leyendo = Promise.resolve(guardado);
        pintarBotones();
        dialogo.close();
      }, borrar);
    }
  });
  // Nada de contraseñas en el documento con el diálogo cerrado.
  dialogo.addEventListener('close', () => { alEnviar = null; dialogo.querySelector('[data-cuerpo]').innerHTML = ''; });
  document.querySelectorAll('[data-env-guardado]').forEach((b) => b.addEventListener('click', pedirApertura));
  alLeerArchivoEnv(ofrecerGuardar);
  alCambiarEnv(pintarBotones);
}
