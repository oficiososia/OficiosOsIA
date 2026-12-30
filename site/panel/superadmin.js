// Ajustes → «Superadmin de clientes». Se carga el .env del portátil (no se sube: se lee aquí) y,
// por cada cliente, se ve el estado de su Supabase, su GitHub y su Vercel y se actúa sobre ellos:
// variables de Vercel, redesplegar, SQL y fusionar PRs. Los tokens viven solo en esta pestaña y
// viajan, en cada petición, únicamente los del cliente con el que se trabaja.
import { alCambiarEnv, cargarArchivoEnv, clientesEnv, ignoradasEnv } from './credenciales.js';
import { olvidarEnvGuardado } from './env-guardado.js';
import { api, enlace, escapar } from './util.js';

const vista = document.querySelector('[data-vista="superadmin"]');
const lista = vista.querySelector('[data-superadmin]');
const avisos = vista.querySelector('[data-avisos-superadmin]');
const archivo = document.querySelector('[data-env-archivo]');
const olvidar = document.querySelector('[data-env-olvidar]');

let clientes = [];
let elegido = '';
const pestanas = vista.querySelector('[data-superadmin-pestanas]');
const guia = vista.querySelector('[data-superadmin-guia]');
const botonGuia = document.querySelector('[data-superadmin-ver-guia]');
const ENTORNOS = [['production', 'Producción'], ['preview', 'Preview'], ['development', 'Desarrollo']];

const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const clienteDe = (el) => clientes.find((c) => c.prefijo === el.closest('[data-prefijo]')?.dataset.prefijo);
const pedir = (cliente, accion, extra = {}) => api('/api/superadmin', { method: 'POST', body: { accion, credenciales: cliente.credenciales, ...extra } });
const tiene = (c, ...claves) => claves.every((k) => c.credenciales[k]);

// ── Pintar ──

function htmlServicio(titulo, e, cuerpo) {
  if (!e) return `<div class="servicio"><h3>${titulo}</h3><p class="conexion__detalle">Comprobando…</p></div>`;
  const marca = e.ok ? '<span class="estado estado--activo">Conectado</span>'
    : e.sinConfig ? '<span class="estado estado--pausado">Sin datos</span>'
      : '<span class="estado estado--dudas">Error</span>';
  return `<div class="servicio"><div class="conexion__cabeza"><h3>${titulo}</h3>${marca}</div>
    ${e.ok ? cuerpo(e) : `<p class="conexion__detalle">${escapar(e.error)}</p>`}</div>`;
}

function htmlEstado(c) {
  const e = c.estado || {};
  const supabase = htmlServicio('Supabase', e.supabase, (s) => `<p class="conexion__detalle">${escapar(s.nombre)} · ${escapar(s.region)}<br>Estado: <strong class="${s.sano ? '' : 'alerta'}">${escapar(s.estado)}</strong></p>`);
  const github = htmlServicio('GitHub', e.github, (g) => `<p class="conexion__detalle"><a href="https://github.com/${escapar(c.credenciales.GITHUB_REPO)}" target="_blank" rel="noopener">${escapar(c.credenciales.GITHUB_REPO)}</a> · rama ${escapar(g.rama)}<br>
      Último commit: ${enlace(g.ultimoCommit.url) ? `<a href="${enlace(g.ultimoCommit.url)}" target="_blank" rel="noopener">${escapar(g.ultimoCommit.sha)}</a>` : escapar(g.ultimoCommit.sha)} ${escapar(g.ultimoCommit.mensaje)} (${escapar(fecha(g.ultimoCommit.fecha))})</p>
    ${g.prs.length ? `<ul class="superadmin__prs">${g.prs.map((p) => `<li><a href="${enlace(p.url) || '#'}" target="_blank" rel="noopener">#${p.numero} ${escapar(p.titulo)}</a> <span class="conexion__detalle">${escapar(p.autor || '')}${p.borrador ? ' · borrador' : ''}</span>
      ${p.borrador ? '' : `<button type="button" class="btn btn--ghost btn--mini" data-fusionar="${p.numero}">Fusionar</button>`}</li>`).join('')}</ul>` : '<p class="conexion__detalle">Sin PRs abiertos.</p>'}`);
  const vercel = htmlServicio('Vercel', e.vercel, (v) => `<p class="conexion__detalle">${escapar(v.nombre)}<br>${v.despliegue
    ? `Producción: <strong>${escapar(v.despliegue.estado)}</strong> · ${escapar(fecha(v.despliegue.fecha))}${v.despliegue.commit ? ` · ${escapar(v.despliegue.commit)}` : ''}${enlace(v.despliegue.url) ? ` · <a href="${enlace(v.despliegue.url)}" target="_blank" rel="noopener">abrir</a>` : ''}`
    : 'Aún sin despliegues en producción.'}</p>
    <div class="conexion__botones"><button type="button" class="btn btn--ghost btn--mini" data-redesplegar>Redesplegar producción</button></div>`);
  return supabase + github + vercel;
}

function htmlVariables(c) {
  if (!tiene(c, 'VERCEL_PROJECT', 'VERCEL_TOKEN')) return '<p class="conexion__detalle">Para ver y cambiar sus variables, pon VERCEL_PROJECT y VERCEL_TOKEN en el .env.</p>';
  if (c.errorVariables) return `<p class="error">${escapar(c.errorVariables)}</p>`;
  if (!c.variables) return '<p class="conexion__detalle">Leyendo sus variables…</p>';
  const enVercel = new Set(c.variables.map((v) => v.nombre));
  const delEnv = Object.keys(c.variables_env);
  return `<table class="superadmin__tabla"><thead><tr><th>Variable en Vercel</th><th>Entornos</th><th>Cambiada</th><th></th></tr></thead><tbody>
    ${c.variables.map((v) => `<tr><td><code>${escapar(v.nombre)}</code></td><td>${escapar(v.entornos.join(', '))}</td><td>${escapar(fecha(v.editada))}</td>
      <td><button type="button" class="btn btn--ghost btn--mini" data-borrar-variable="${escapar(v.id)}" data-nombre="${escapar(v.nombre)}">Quitar</button></td></tr>`).join('') || '<tr><td colspan="4">No tiene variables.</td></tr>'}
  </tbody></table>
  ${delEnv.length ? `<p class="conexion__detalle">Variables de tu .env para este cliente:</p><ul class="superadmin__env">${delEnv.map((n) => `<li><code>${escapar(n)}</code>
    ${enVercel.has(n) ? '<span class="estado estado--activo">En Vercel</span>' : '<span class="estado estado--pausado">No está en Vercel</span>'}
    <button type="button" class="btn btn--ghost btn--mini" data-subir-variable="${escapar(n)}">${enVercel.has(n) ? 'Actualizar en Vercel' : 'Subir a Vercel'}</button></li>`).join('')}</ul>` : ''}`;
}

function htmlSql(c) {
  if (!c.sql) return '';
  if (c.sql.error) return `<p class="error">${escapar(c.sql.error)}</p>`;
  const { filas, total } = c.sql;
  if (!filas.length) return '<p class="enviada">Hecho. No devuelve filas.</p>';
  const columnas = [...new Set(filas.flatMap((f) => Object.keys(f)))];
  const celda = (v) => escapar(v !== null && typeof v === 'object' ? JSON.stringify(v) : v ?? 'null');
  return `<p class="conexion__detalle">${total} fila${total === 1 ? '' : 's'}${total > filas.length ? ` (se enseñan ${filas.length})` : ''}</p>
    <table class="superadmin__tabla"><thead><tr>${columnas.map((k) => `<th>${escapar(k)}</th>`).join('')}</tr></thead>
    <tbody>${filas.map((f) => `<tr>${columnas.map((k) => `<td>${celda(f[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function htmlCliente(c) {
  const faltan = ['SUPABASE_ACCESS_TOKEN', 'GITHUB_TOKEN', 'VERCEL_TOKEN'].filter((k) => !c.credenciales[k]);
  return `<li class="conexion superadmin" data-prefijo="${escapar(c.prefijo)}"${c.prefijo === elegido ? '' : ' hidden'}>
    <div class="conexion__cabeza"><div><h2 class="conexion__nombre">${escapar(c.nombre)}</h2>
      <p class="conexion__detalle">Prefijo <code>${escapar(c.prefijo)}__</code>${faltan.length ? ` · faltan ${faltan.map(escapar).join(', ')}` : ''}</p></div>
      <button type="button" class="btn btn--ghost btn--mini" data-comprobar>Comprobar</button></div>
    <div class="superadmin__servicios" data-estado>${htmlEstado(c)}</div>
    <div class="superadmin__bloques">
    <section class="superadmin__bloque"><h3>Variables de Vercel</h3>
      <div class="superadmin__desliza" data-variables>${htmlVariables(c)}</div>
      ${tiene(c, 'VERCEL_PROJECT', 'VERCEL_TOKEN') ? `<form class="conexion__form" data-form-variable>
        <label class="campo">Nombre<input name="nombre" autocomplete="off" spellcheck="false" placeholder="RESEND_API_KEY" required></label>
        <label class="campo">Valor<input name="valor" type="password" autocomplete="off" spellcheck="false" required></label>
        <fieldset class="superadmin__entornos">${ENTORNOS.map(([v, t]) => `<label><input type="checkbox" name="entornos" value="${v}"${v === 'development' ? '' : ' checked'}> ${t}</label>`).join('')}</fieldset>
        <div class="conexion__botones"><button type="submit" class="btn btn--amber btn--mini">Guardar en Vercel</button></div>
      </form>` : ''}
      <p class="conexion__detalle">Después de cambiar variables, redespliega producción para que las coja.</p>
    </section>
    <section class="superadmin__bloque"><h3>SQL en su Supabase</h3>
      <form class="superadmin__sql" data-form-sql>
        <label class="campo">SQL<textarea name="sql" spellcheck="false" placeholder="select count(*) from auth.users;" required></textarea></label>
        <div class="conexion__botones"><button type="submit" class="btn btn--amber btn--mini"${tiene(c, 'SUPABASE_URL', 'SUPABASE_ACCESS_TOKEN') ? '' : ' disabled'}>Lanzar en producción</button></div>
      </form>
      <div class="superadmin__desliza" data-sql>${htmlSql(c)}</div>
    </section>
    </div>
    <p class="error" data-error-superadmin role="alert" hidden></p>
  </li>`;
}

const tarjeta = (c) => lista.querySelector(`[data-prefijo="${CSS.escape(c.prefijo)}"]`);
const repintar = (c, parte) => {
  const t = tarjeta(c);
  if (!t) return;
  if (parte === 'estado') t.querySelector('[data-estado]').innerHTML = htmlEstado(c);
  if (parte === 'variables') t.querySelector('[data-variables]').innerHTML = htmlVariables(c);
  if (parte === 'sql') t.querySelector('[data-sql]').innerHTML = htmlSql(c);
};
function avisar(el, texto, bien = false) {
  const caja = el.closest('[data-prefijo]').querySelector('[data-error-superadmin]');
  caja.className = bien ? 'enviada' : 'error';
  caja.textContent = texto || '';
  caja.hidden = !texto;
}

// ── Datos ──

async function comprobar(c) {
  c.estado = null;
  repintar(c, 'estado');
  try {
    c.estado = await pedir(c, 'estado');
  } catch (error) {
    const fallo = { ok: false, error: error.message };
    c.estado = { supabase: fallo, github: fallo, vercel: fallo };
  }
  repintar(c, 'estado');
}

async function cargarVariables(c) {
  if (!tiene(c, 'VERCEL_PROJECT', 'VERCEL_TOKEN')) return;
  c.variables = null;
  c.errorVariables = '';
  repintar(c, 'variables');
  try {
    ({ variables: c.variables } = await pedir(c, 'variables'));
  } catch (error) {
    c.errorVariables = error.message;
  }
  repintar(c, 'variables');
}

// Un cliente cada vez, con pestañas: así la vista cabe en la pantalla sin scroll.
function pintarPestanas() {
  pestanas.hidden = clientes.length < 2;
  pestanas.innerHTML = clientes.map((c) => `<button type="button" role="tab" data-elegir="${escapar(c.prefijo)}" aria-selected="${c.prefijo === elegido}">${escapar(c.nombre)}</button>`).join('');
}

function elegir(prefijo) {
  elegido = prefijo;
  pintarPestanas();
  lista.querySelectorAll('[data-prefijo]').forEach((li) => { li.hidden = li.dataset.prefijo !== prefijo; });
  const c = clientes.find((x) => x.prefijo === prefijo);
  if (c && !c.variables && !c.errorVariables) cargarVariables(c);
}

function pintarTodo() {
  olvidar.hidden = !clientes.length;
  botonGuia.hidden = !clientes.length;
  vista.classList.toggle('superadmin--cargado', clientes.length > 0);
  guia.hidden = clientes.length > 0;
  lista.hidden = !clientes.length;
  lista.innerHTML = clientes.map(htmlCliente).join('');
  pintarPestanas();
}

// El .env lo comparten todas las vistas (credenciales.js): se carga aquí, en Clientes o en Paneles.
function alCargarEnv({ clientes: leidos, ignoradas, archivo: nombreArchivo }) {
  clientes = leidos.map((c) => ({ ...c, variables_env: c.variables, variables: null, estado: null, sql: null }));
  elegido = clientes[0]?.prefijo || '';
  avisos.innerHTML = !clientes.length ? (nombreArchivo ? '' : '<div class="aviso">Credenciales olvidadas.</div>') : [
    `<div class="aviso">Cargado <strong>${escapar(nombreArchivo)}</strong>: ${clientes.length} cliente${clientes.length === 1 ? '' : 's'}.</div>`,
    ignoradas.length ? `<div class="aviso">Sin prefijo de cliente (no se usan): ${ignoradas.map(escapar).join(', ')}.</div>` : '',
  ].join('');
  pintarTodo();
  clientes.forEach(comprobar);
  if (elegido) elegir(elegido);
}

// ── Acciones ──

async function alClic(e) {
  const boton = e.target.closest('button');
  if (!boton || !lista.contains(boton) || boton.type === 'submit') return;
  const c = clienteDe(boton);
  if (!c) return;
  avisar(boton, '');
  const hacer = async (fn) => {
    boton.disabled = true;
    try { await fn(); } catch (error) { avisar(boton, error.message); } finally { boton.disabled = false; }
  };
  if (boton.matches('[data-comprobar]')) return hacer(() => Promise.all([comprobar(c), c.variables ? cargarVariables(c) : null]));
  if (boton.matches('[data-redesplegar]')) {
    if (!confirm(`¿Redesplegar producción de ${c.nombre}? Su web se vuelve a construir con el mismo código y las variables actuales.`)) return;
    return hacer(async () => {
      const { despliegue } = await pedir(c, 'redesplegar');
      avisar(boton, `Redespliegue lanzado (${despliegue.estado}). Pulsa «Comprobar» en un par de minutos.`, true);
    });
  }
  if (boton.dataset.fusionar) {
    if (!confirm(`¿Fusionar el PR #${boton.dataset.fusionar} de ${c.nombre} en su rama principal? Si su Vercel despliega desde ahí, irá a producción.`)) return;
    return hacer(async () => {
      const r = await pedir(c, 'fusionar', { numero: Number(boton.dataset.fusionar) });
      avisar(boton, r.fusionado ? `PR #${boton.dataset.fusionar} fusionado (${r.sha}).` : r.mensaje, r.fusionado);
      await comprobar(c);
    });
  }
  if (boton.dataset.borrarVariable) {
    if (!confirm(`¿Quitar ${boton.dataset.nombre} del Vercel de ${c.nombre}? No se puede deshacer.`)) return;
    return hacer(async () => {
      await pedir(c, 'borrarVariable', { variableId: boton.dataset.borrarVariable });
      await cargarVariables(c);
    });
  }
  if (boton.dataset.subirVariable) {
    const nombre = boton.dataset.subirVariable;
    if (!confirm(`¿Poner ${nombre} de tu .env en el Vercel de ${c.nombre} (producción y preview)?`)) return;
    return hacer(async () => {
      await pedir(c, 'guardarVariable', { nombre, valor: c.variables_env[nombre], entornos: ['production', 'preview'] });
      await cargarVariables(c);
    });
  }
}

async function alEnviar(e) {
  const form = e.target;
  const c = clienteDe(form);
  if (!c) return;
  e.preventDefault();
  const boton = form.querySelector('button[type="submit"]');
  avisar(form, '');
  boton.disabled = true;
  try {
    if (form.matches('[data-form-variable]')) {
      const entornos = [...form.querySelectorAll('[name="entornos"]:checked')].map((i) => i.value);
      await pedir(c, 'guardarVariable', { nombre: form.elements.nombre.value, valor: form.elements.valor.value, entornos });
      form.reset();
      await cargarVariables(c);
    }
    if (form.matches('[data-form-sql]')) {
      if (!confirm(`¿Lanzar este SQL en la base de producción de ${c.nombre}?`)) return;
      try {
        c.sql = await pedir(c, 'sql', { sql: form.elements.sql.value });
      } catch (error) {
        c.sql = { error: error.message };
      }
      repintar(c, 'sql');
    }
  } catch (error) {
    avisar(form, error.message);
  } finally {
    boton.disabled = false;
  }
}

async function leerArchivo(file) {
  try {
    await cargarArchivoEnv(file);
  } catch (error) {
    avisos.innerHTML = `<div class="aviso">${escapar(error.message)}</div>`;
  }
}

export function iniciarSuperadmin() {
  archivo.addEventListener('change', () => { leerArchivo(archivo.files[0]); archivo.value = ''; });
  olvidar.addEventListener('click', olvidarEnvGuardado);
  alCambiarEnv(alCargarEnv);
  if (clientesEnv().length) alCargarEnv({ clientes: clientesEnv(), ignoradas: ignoradasEnv(), archivo: '.env' });
  lista.addEventListener('click', alClic);
  lista.addEventListener('submit', alEnviar);
  pestanas.addEventListener('click', (e) => { const b = e.target.closest('[data-elegir]'); if (b) elegir(b.dataset.elegir); });
  botonGuia.addEventListener('click', () => { guia.hidden = !guia.hidden; botonGuia.setAttribute('aria-expanded', String(!guia.hidden)); });
  vista.addEventListener('dragover', (e) => e.preventDefault());
  vista.addEventListener('drop', (e) => {
    e.preventDefault();
    leerArchivo(e.dataTransfer.files[0]);
  });
}
