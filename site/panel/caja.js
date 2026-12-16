// Caja fuerte de la Wiki: una página cuyo contenido se cifra aquí, en el navegador, antes de
// salir hacia el servidor. Ni el panel, ni Supabase, ni Vercel ven la contraseña ni el texto.
//
// Cómo va el cifrado (Web Crypto, sin librerías):
// · Cada caja tiene una llave de datos aleatoria (AES-256-GCM) que cifra el contenido.
// · Esa llave se guarda envuelta con una llave que sale de la contraseña (PBKDF2-SHA256,
//   600.000 vueltas, sal aleatoria) y, si se pidió, otra vez con el código de recuperación.
// · Cambiar la contraseña solo vuelve a envolver la llave de datos; el contenido no se toca.
// · Todo va atado al id de la página (datos asociados): copiar el sobre a otra fila no sirve.
// La llave abierta solo vive en la memoria de esta pestaña y se olvida al cerrar la caja, al
// salir de ella o tras 5 minutos sin tocarla.
import { crearEditor } from './editor.js';
import { escapar } from './util.js';

export const ITERACIONES = 600_000;
export const MIN_CONTRASENA = 10;
const INACTIVIDAD = 5 * 60 * 1000;
const TIPOS = new Set(['parrafo', 'h1', 'h2', 'h3', 'lista', 'numerada', 'tarea', 'cita', 'aviso', 'codigo', 'separador']);
const ALFABETO = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789'; // sin I, L, O ni U: no se confunden al copiarlo a mano

const codificar = new TextEncoder();
const descodificar = new TextDecoder();
const aB64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function deB64(texto) {
  const b = atob(String(texto).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
// btoa con «...» revienta con contenidos grandes: se hace por trozos.
function aB64Grande(bytes) {
  const v = new Uint8Array(bytes);
  let binario = '';
  for (let i = 0; i < v.length; i += 0x8000) binario += String.fromCharCode(...v.subarray(i, i + 0x8000));
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const azar = (n) => crypto.getRandomValues(new Uint8Array(n));
const asociado = (tipo, id) => codificar.encode(`oficiososia-caja:${tipo}:${id}`);

// Llaves abiertas, por id de página. Solo en memoria.
const llaves = new Map();
export function cerrarCajas() { llaves.clear(); }

async function derivar(secreto, sal, iteraciones) {
  const base = await crypto.subtle.importKey('raw', codificar.encode(secreto.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteraciones }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function envolver(llaveDatos, secreto, iteraciones, id) {
  const sal = azar(16);
  const iv = azar(12);
  const crudo = await crypto.subtle.exportKey('raw', llaveDatos);
  const dato = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: asociado('llave', id) }, await derivar(secreto, sal, iteraciones), crudo);
  return { sal: aB64(sal), iv: aB64(iv), dato: aB64(dato) };
}

async function desenvolver(envuelta, secreto, iteraciones, id) {
  const llave = await derivar(secreto, deB64(envuelta.sal), iteraciones);
  const crudo = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(envuelta.iv), additionalData: asociado('llave', id) }, llave, deB64(envuelta.dato));
  return crypto.subtle.importKey('raw', crudo, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}

export async function cifrarContenido(sobre, llaveDatos, bloques, id) {
  const iv = azar(12);
  const datos = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: asociado('datos', id) }, llaveDatos, codificar.encode(JSON.stringify(bloques)));
  return { ...sobre, iv: aB64(iv), datos: aB64Grande(datos) };
}

// Lo que sale de la caja se vuelve a limpiar: el servidor no puede revisarlo porque no lo ve.
function limpiarBloques(lista) {
  if (!Array.isArray(lista)) return [];
  return lista.filter((b) => b && TIPOS.has(b.tipo)).map((b) => ({
    id: String(b.id || '').slice(0, 40) || Math.random().toString(36).slice(2, 10),
    tipo: b.tipo,
    ...(b.tipo === 'separador' ? {} : { texto: String(b.texto ?? '').slice(0, 20000) }),
    ...(b.tipo === 'tarea' ? { hecha: b.hecha === true } : {}),
    ...(b.tipo === 'aviso' ? { icono: String(b.icono || '💡').slice(0, 16) } : {}),
    ...(b.tipo === 'codigo' ? { lenguaje: String(b.lenguaje || '').slice(0, 30) } : {}),
    ...(['lista', 'numerada', 'tarea'].includes(b.tipo) ? { nivel: Math.max(0, Math.min(4, Number.parseInt(b.nivel, 10) || 0)) } : {}),
  }));
}

export async function descifrarContenido(sobre, llaveDatos, id) {
  const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(sobre.iv), additionalData: asociado('datos', id) }, llaveDatos, deB64(sobre.datos));
  return limpiarBloques(JSON.parse(descodificar.decode(claro)));
}

export function nuevoCodigo() {
  const bytes = azar(32);
  const letras = [...bytes].map((b) => ALFABETO[b % 32]).join('');
  return letras.match(/.{4}/g).join('-');
}
const normalizarCodigo = (codigo) => String(codigo).toUpperCase().replace(/[^A-Z0-9]/g, '').match(/.{1,4}/g)?.join('-') || '';

export async function crearSobre(contrasena, id, { recuperacion = true } = {}) {
  const llaveDatos = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const codigo = recuperacion ? nuevoCodigo() : null;
  const sobre = {
    v: 1,
    iter: ITERACIONES,
    clave: await envolver(llaveDatos, contrasena, ITERACIONES, id),
    recuperacion: codigo ? await envolver(llaveDatos, codigo, ITERACIONES, id) : null,
  };
  return { sobre: await cifrarContenido(sobre, llaveDatos, [{ id: 'c1', tipo: 'parrafo', texto: '' }], id), llaveDatos, codigo };
}

export async function abrirSobre(sobre, secreto, id, { conCodigo = false } = {}) {
  const envuelta = conCodigo ? sobre.recuperacion : sobre.clave;
  if (!envuelta) throw new Error('Esta caja no tiene código de recuperación.');
  let llaveDatos;
  try {
    llaveDatos = await desenvolver(envuelta, conCodigo ? normalizarCodigo(secreto) : secreto, sobre.iter, id);
  } catch {
    throw new Error(conCodigo ? 'Ese código de recuperación no es el de esta caja.' : 'Contraseña incorrecta.');
  }
  return { llaveDatos, bloques: await descifrarContenido(sobre, llaveDatos, id) };
}

export async function cambiarContrasena(sobre, llaveDatos, nueva, id) {
  return { ...sobre, iter: sobre.iter, clave: await envolver(llaveDatos, nueva, sobre.iter, id) };
}

export async function cambiarCodigo(sobre, llaveDatos, id) {
  const codigo = nuevoCodigo();
  return { sobre: { ...sobre, recuperacion: await envolver(llaveDatos, codigo, sobre.iter, id) }, codigo };
}

// ── Interfaz ─────────────────────────────────────────────────────────────────
// guardar(sobre) → Promise: guarda el sobre cifrado en la página (con su versión).
// conRecuperacion: si al crear una caja se genera código de recuperación.
export function pintarCaja(contenedor, { pagina, guardar, aviso, conRecuperacion = true }) {
  const id = pagina.id;
  let sobre = pagina.caja;
  let editor = null;
  let temporizador = null;
  let cola = Promise.resolve();
  let destruida = false;

  const tocar = () => {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => cerrar('La caja se ha cerrado tras 5 minutos sin usarla.'), INACTIVIDAD);
  };

  function cerrar(mensaje) {
    clearTimeout(temporizador);
    editor?.guardarYa();
    editor?.destruir();
    editor = null;
    llaves.delete(id);
    if (destruida) return;
    pintarCerrada();
    if (mensaje) aviso(mensaje);
  }

  // Cada cambio se cifra y se guarda en orden.
  function guardarBloques(bloques) {
    const llaveDatos = llaves.get(id);
    if (!llaveDatos) return;
    cola = cola.then(async () => {
      sobre = await cifrarContenido(sobre, llaveDatos, bloques, id);
      await guardar(sobre);
    }).catch((error) => aviso(`No se ha guardado: ${error.message}`, 'error'));
  }

  function formulario(html, alEnviar) {
    contenedor.innerHTML = html;
    const form = contenedor.querySelector('form');
    const error = contenedor.querySelector('[data-caja-error]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const boton = form.querySelector('[type="submit"]');
      error.textContent = '';
      boton.disabled = true;
      boton.dataset.texto ??= boton.textContent;
      boton.textContent = 'Un momento…';
      try { await alEnviar(new FormData(form)); } catch (err) {
        error.textContent = err.message;
        boton.disabled = false;
        boton.textContent = boton.dataset.texto;
      }
    });
    form.querySelector('input')?.focus();
    return form;
  }

  const campoContrasena = (nombre, etiqueta, extra = '') => `<label class="caja__campo"><span>${etiqueta}</span><input type="password" name="${nombre}" autocomplete="${nombre === 'actual' ? 'current-password' : 'new-password'}" required minlength="${nombre === 'actual' ? 1 : MIN_CONTRASENA}" ${extra}></label>`;

  function comprobarNueva(datos) {
    const nueva = String(datos.get('nueva') || '');
    if (nueva.length < MIN_CONTRASENA) throw new Error(`La contraseña necesita al menos ${MIN_CONTRASENA} caracteres.`);
    if (nueva !== datos.get('repetir')) throw new Error('Las dos contraseñas no coinciden.');
    return nueva;
  }

  function pintarNueva() {
    formulario(`<div class="caja caja--cerrada">
      <p class="caja__candado" aria-hidden="true">🔐</p>
      <h2>Pon la contraseña de esta caja fuerte</h2>
      <p>Lo que escribas aquí se cifra en tu navegador con esta contraseña. En la base de datos solo queda texto cifrado: nadie puede leerlo sin ella, ni desde Supabase.</p>
      <form class="caja__form">
        ${campoContrasena('nueva', 'Contraseña')}
        ${campoContrasena('repetir', 'Repite la contraseña')}
        <p class="caja__nota">Mínimo ${MIN_CONTRASENA} caracteres. ${conRecuperacion ? 'Al crearla verás un código de recuperación para apuntar.' : 'Si se olvida, el contenido se pierde para siempre.'}</p>
        <p class="error caja__error" data-caja-error role="alert"></p>
        <button type="submit" class="btn btn--amber">Crear caja fuerte</button>
      </form>
    </div>`, async (datos) => {
      const nueva = comprobarNueva(datos);
      const { sobre: creado, llaveDatos, codigo } = await crearSobre(nueva, id, { recuperacion: conRecuperacion });
      await guardar(creado);
      sobre = creado;
      llaves.set(id, llaveDatos);
      if (codigo) pintarCodigo(codigo, () => abrir([{ id: 'c1', tipo: 'parrafo', texto: '' }]));
      else abrir([{ id: 'c1', tipo: 'parrafo', texto: '' }]);
    });
  }

  function pintarCodigo(codigo, seguir) {
    contenedor.innerHTML = `<div class="caja caja--cerrada">
      <p class="caja__candado" aria-hidden="true">🧾</p>
      <h2>Apunta el código de recuperación</h2>
      <p>Sirve para abrir la caja y poner otra contraseña si se olvida la actual. Solo se enseña ahora: guárdalo fuera del panel (en un gestor de contraseñas o en papel).</p>
      <p class="caja__codigo" data-codigo>${escapar(codigo)}</p>
      <div class="caja__acciones">
        <button type="button" class="btn btn--ghost" data-copiar>Copiar</button>
        <button type="button" class="btn btn--amber" data-seguir>Ya lo he apuntado</button>
      </div>
    </div>`;
    contenedor.querySelector('[data-copiar]').addEventListener('click', async (e) => {
      try { await navigator.clipboard.writeText(codigo); e.currentTarget.textContent = 'Copiado'; } catch { aviso('No se ha podido copiar: selecciónalo a mano.', 'error'); }
    });
    contenedor.querySelector('[data-seguir]').addEventListener('click', seguir);
  }

  function pintarCerrada() {
    formulario(`<div class="caja caja--cerrada">
      <p class="caja__candado" aria-hidden="true">🔒</p>
      <h2>Caja fuerte cerrada</h2>
      <p>El contenido está cifrado. Escribe la contraseña para abrirla en esta pestaña.</p>
      <form class="caja__form">
        ${campoContrasena('actual', 'Contraseña')}
        <p class="error caja__error" data-caja-error role="alert"></p>
        <button type="submit" class="btn btn--amber">Abrir</button>
      </form>
      ${sobre.recuperacion ? '<button type="button" class="boton-texto caja__olvido" data-olvido>He olvidado la contraseña</button>' : ''}
    </div>`, async (datos) => {
      const { llaveDatos, bloques } = await abrirSobre(sobre, String(datos.get('actual')), id);
      llaves.set(id, llaveDatos);
      abrir(bloques);
    });
    contenedor.querySelector('[data-olvido]')?.addEventListener('click', pintarRecuperar);
  }

  function pintarRecuperar() {
    formulario(`<div class="caja caja--cerrada">
      <p class="caja__candado" aria-hidden="true">🧾</p>
      <h2>Abrir con el código de recuperación</h2>
      <p>Escribe el código que se apuntó al crear la caja y elige una contraseña nueva. Después verás un código nuevo: el anterior deja de valer.</p>
      <form class="caja__form">
        <label class="caja__campo"><span>Código de recuperación</span><input type="text" name="codigo" autocomplete="off" spellcheck="false" required placeholder="XXXX-XXXX-…"></label>
        ${campoContrasena('nueva', 'Contraseña nueva')}
        ${campoContrasena('repetir', 'Repite la contraseña nueva')}
        <p class="error caja__error" data-caja-error role="alert"></p>
        <button type="submit" class="btn btn--amber">Abrir y cambiar la contraseña</button>
      </form>
      <button type="button" class="boton-texto caja__olvido" data-volver>Volver</button>
    </div>`, async (datos) => {
      const nueva = comprobarNueva(datos);
      const { llaveDatos, bloques } = await abrirSobre(sobre, String(datos.get('codigo')), id, { conCodigo: true });
      const conClave = await cambiarContrasena(sobre, llaveDatos, nueva, id);
      const { sobre: nuevo, codigo } = await cambiarCodigo(conClave, llaveDatos, id);
      await guardar(nuevo);
      sobre = nuevo;
      llaves.set(id, llaveDatos);
      pintarCodigo(codigo, () => abrir(bloques));
    });
    contenedor.querySelector('[data-volver]').addEventListener('click', pintarCerrada);
  }

  function pintarCambio(bloques) {
    formulario(`<div class="caja caja--cerrada">
      <p class="caja__candado" aria-hidden="true">🔑</p>
      <h2>Cambiar la contraseña</h2>
      <p>Las personas que tengan la anterior dejarán de poder abrir la caja.</p>
      <form class="caja__form">
        ${campoContrasena('actual', 'Contraseña actual')}
        ${campoContrasena('nueva', 'Contraseña nueva')}
        ${campoContrasena('repetir', 'Repite la contraseña nueva')}
        <p class="error caja__error" data-caja-error role="alert"></p>
        <button type="submit" class="btn btn--amber">Cambiar</button>
      </form>
      <button type="button" class="boton-texto caja__olvido" data-volver>Volver</button>
    </div>`, async (datos) => {
      const nueva = comprobarNueva(datos);
      const { llaveDatos } = await abrirSobre(sobre, String(datos.get('actual')), id);
      await cola;
      const nuevo = await cambiarContrasena(sobre, llaveDatos, nueva, id);
      await guardar(nuevo);
      sobre = nuevo;
      aviso('Contraseña cambiada.');
      abrir(bloques);
    });
    contenedor.querySelector('[data-volver]').addEventListener('click', () => abrir(bloques));
  }

  async function nuevoCodigoRecuperacion(bloques) {
    await cola;
    const { sobre: nuevo, codigo } = await cambiarCodigo(sobre, llaves.get(id), id);
    await guardar(nuevo);
    sobre = nuevo;
    pintarCodigo(codigo, () => abrir(bloques));
  }

  function abrir(bloques) {
    if (destruida) return;
    contenedor.innerHTML = `<div class="caja caja--abierta">
      <div class="caja__barra">
        <span class="caja__estado">🔓 Abierta · se cierra sola tras 5 min sin uso</span>
        <button type="button" class="boton-texto" data-cambiar>Cambiar contraseña</button>
        ${conRecuperacion || sobre.recuperacion ? `<button type="button" class="boton-texto" data-codigo-nuevo>${sobre.recuperacion ? 'Código de recuperación nuevo' : 'Crear código de recuperación'}</button>` : ''}
        <button type="button" class="btn btn--ghost" data-cerrar>🔒 Cerrar caja</button>
      </div>
      <div class="editor-bloques" data-editor></div>
    </div>`;
    editor = crearEditor(contenedor.querySelector('[data-editor]'), {
      bloques,
      alCambiar: (lista) => { bloques = lista; guardarBloques(lista); },
      crearSubpagina: null,
    });
    const leer = () => { editor?.guardarYa(); return bloques; };
    contenedor.querySelector('[data-cerrar]').addEventListener('click', () => cerrar());
    contenedor.querySelector('[data-cambiar]').addEventListener('click', () => { const b = leer(); editor.destruir(); editor = null; pintarCambio(b); });
    contenedor.querySelector('[data-codigo-nuevo]')?.addEventListener('click', async () => {
      const b = leer();
      try { editor?.destruir(); editor = null; await nuevoCodigoRecuperacion(b); } catch (error) { aviso(error.message, 'error'); abrir(b); }
    });
    tocar();
  }

  contenedor.addEventListener('keydown', tocar);
  contenedor.addEventListener('pointerdown', tocar);

  if (!sobre) pintarNueva();
  else if (llaves.has(id)) {
    // Ya estaba abierta (p. ej. se recargó la página tras un aviso de versión).
    descifrarContenido(sobre, llaves.get(id), id).then(abrir).catch(() => { llaves.delete(id); pintarCerrada(); });
  } else pintarCerrada();

  return {
    guardarYa: () => editor?.guardarYa(),
    // Al salir de la página la caja se cierra: la llave se olvida.
    destruir({ olvidar = true } = {}) {
      destruida = true;
      clearTimeout(temporizador);
      editor?.destruir();
      editor = null;
      if (olvidar) llaves.delete(id);
    },
    actualizar(nuevo) { sobre = nuevo; },
  };
}
