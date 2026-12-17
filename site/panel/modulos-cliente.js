// Clientes → «Redes sociales» y «Facturas» de un cliente (hoy, Cristalería BV): cómo están, qué
// falta para que funcionen y botones para lanzar sus tareas sin entrar en su Super Admin. Se lee con
// las credenciales del .env (token sbp_ de Supabase) y nada de lo que se ve lleva tokens ni secretos.
import { api, enlace, escapar } from './util.js';

const CACHE_MS = 60_000;
const cache = new Map(); // prefijo → { cuando, datos }

const num = (n) => (n == null ? '—' : Number(n).toLocaleString('es-ES'));
const usd = (n) => (n == null ? '—' : `${Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`);
const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const dia = (iso) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const vacio = (texto) => `<p class="cliente__vacio">${escapar(texto)}</p>`;
const chip = (texto, clase) => `<span class="estado estado--${clase}">${escapar(texto)}</span>`;
const diasHasta = (iso) => (iso ? Math.floor((new Date(iso) - Date.now()) / 86400000) : null);

const NOMBRE = { rrss: 'Redes sociales', facturas: 'Facturas' };
const ESTADO_CUENTA = {
  conectada: ['Conectada', 'activo'],
  sin_conectar: ['Sin conectar', 'pausado'],
  eligiendo_pagina: ['Falta elegir la página', 'pendiente'],
  caducada: ['Caducada', 'dudas'],
  error: ['Con error', 'dudas'],
};
const RED = { instagram: 'Instagram', facebook: 'Facebook' };
const FORMATO = { foto: 'Foto', carrusel: 'Carrusel', reel: 'Reel', story: 'Historia' };
const BOTONES = {
  rrss: [['programar', 'Publicar ya lo programado'], ['metricas', 'Copiar métricas ahora'], ['mantenimiento', 'Mantenimiento']],
  facturas: [['rescatar', 'Rescatar lecturas paradas'], ['clasificar', 'Clasificar productos ahora']],
};

const cifras = (filas) => `<dl class="tarjeta-cliente__cifras modulos__cifras">${filas.map(([t, v, clase = '']) => `<div><dt>${escapar(t)}</dt><dd class="${clase}">${v}</dd></div>`).join('')}</dl>`;

// ── Redes sociales ──

function htmlCuenta(c) {
  if (!c) return vacio('No hay datos de la conexión con Meta.');
  const [texto, clase] = ESTADO_CUENTA[c.estado] || [c.estado, 'pausado'];
  const caduca = diasHasta(c.accesoDatosCaduca ?? c.tokenCaduca);
  const avisoCaduca = caduca != null && caduca < 15
    ? `<div class="aviso"><strong>La conexión caduca ${caduca < 0 ? 'ya' : `en ${caduca} día${caduca === 1 ? '' : 's'}`}.</strong> Que alguien de la cristalería pulse «Renovar conexión» en RRSS › Conexión y estilo de su admin.</div>`
    : '';
  return `<p class="modulos__fila">${chip(texto, clase)}
      ${c.igUsuario ? ` Instagram <strong>@${escapar(c.igUsuario)}</strong>` : ''}${c.fbPagina ? ` · Facebook <strong>${escapar(c.fbPagina)}</strong>` : ''}
      ${c.origen === 'secretos' ? ' · con token de usuario del sistema' : ''}</p>
    <p class="cliente__nota">Conectada el ${escapar(dia(c.conectadoEn))} · comprobada ${escapar(fecha(c.comprobadoEn))}
      · ${c.permisos?.length || 0} permisos${c.tokenCaduca ? ` · el token caduca el ${escapar(dia(c.tokenCaduca))}` : ''}${c.accesoDatosCaduca ? ` · acceso a datos hasta el ${escapar(dia(c.accesoDatosCaduca))}` : ''}</p>
    ${c.error ? `<div class="aviso"><strong>Error de Meta:</strong> ${escapar(c.error)}</div>` : ''}${avisoCaduca}
    ${c.estado !== 'conectada' ? '<p class="cliente__nota">Conectar con Facebook lo hace quien administra la página, desde RRSS › Conexión y estilo del admin de la cristalería (Meta exige que sea esa persona). Antes tienen que estar los secretos de abajo en verde.</p>' : ''}`;
}

function htmlRrss(r) {
  if (r?.error) return `<div class="aviso">${escapar(r.error)}</div>`;
  const p = r.piezas || {};
  const tabla = (filas, cabeza) => `<div class="modulos__desliza"><table class="tabla-cliente"><thead><tr>${cabeza.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${filas}</tbody></table></div>`;
  return `<h3>Conexión con Instagram y Facebook</h3>${htmlCuenta(r.cuenta)}
    <h3>Publicaciones</h3>
    ${cifras([
    ['Publicadas (30 días)', num(r.publicadas30)],
    ['Programadas', num(r.proximas?.length ?? 0)],
    ['Borradores y listas', num((p.borrador || 0) + (p.lista || 0))],
    ['Publicándose', num((p.publicando || 0) + (p.procesando || 0))],
    ['Con error', num(p.error || 0), p.error ? 'alerta' : ''],
    ['Seguidores Instagram', num(r.seguidores?.seguidores)],
    ['IA hoy', num(r.iaHoy)],
  ])}
    <p class="cliente__nota">Última publicada: ${escapar(fecha(r.ultimaPublicada))}${r.seguidores?.fecha ? ` · métricas del ${escapar(dia(r.seguidores.fecha))}` : ''}</p>
    ${r.proximas?.length ? `<h3>Próximas programadas</h3>${tabla(r.proximas.map((x) => `<tr><td>${escapar(fecha(x.para))}</td><td>${escapar(RED[x.red] || x.red)}</td><td>${escapar(FORMATO[x.formato] || x.formato)}</td><td>${escapar(x.titulo || '')}</td></tr>`).join(''), ['Cuándo', 'Red', 'Formato', 'Publicación'])}` : ''}
    ${r.errores?.length ? `<h3>Con error</h3>${tabla(r.errores.map((x) => `<tr><td>${escapar(fecha(x.cuando))}</td><td>${escapar(RED[x.red] || x.red)} · ${escapar(FORMATO[x.formato] || x.formato)}</td><td>${escapar(x.titulo || '')}</td><td>${escapar(x.error || '')}${x.arreglo ? `<br><small>${escapar(x.arreglo)}</small>` : ''}</td></tr>`).join(''), ['Cuándo', 'Dónde', 'Publicación', 'Qué pasó'])}
      <p class="cliente__nota">Se reintentan desde RRSS › Publicaciones de su admin («Reintentar»).</p>` : ''}`;
}

// ── Facturas ──

function htmlFacturas(f) {
  if (f?.error) return `<div class="aviso">${escapar(f.error)}</div>`;
  const fa = f.facturas || {};
  const t = f.trabajos30 || {};
  return `<h3>Facturas de proveedores</h3>
    ${cifras([
    ['Facturas', num(fa.total)],
    ['Este mes', num(fa.mes)],
    ['Sin revisar', num(fa.sinRevisar), fa.sinRevisar ? 'destaca' : ''],
    ['Con avisos', num(fa.conAvisos), fa.conAvisos ? 'alerta' : ''],
    ['Proveedores', num(f.proveedores)],
    ['Líneas sin clasificar', num(f.sinClasificar), f.sinClasificar ? 'destaca' : ''],
  ])}
    <p class="cliente__nota">Última factura leída: ${escapar(fecha(fa.ultima))}</p>
    <h3>Lectura con IA (30 días)</h3>
    ${cifras([
    ['Leídas', num(t.completado || 0)],
    ['En marcha', num(f.enMarcha)],
    ['Paradas', num(f.parados), f.parados ? 'alerta' : ''],
    ['Fallidas', num(t.fallido || 0), t.fallido ? 'alerta' : ''],
    ['Repetidas por decidir', num(f.duplicados), f.duplicados ? 'destaca' : ''],
    ['Coste', usd(f.coste30)],
  ])}
    ${f.fallidos?.length ? `<h3>Lecturas fallidas</h3><div class="modulos__desliza"><table class="tabla-cliente"><thead><tr><th>Cuándo</th><th>Documento</th><th>Páginas</th><th>Qué pasó</th></tr></thead><tbody>
      ${f.fallidos.map((x) => `<tr><td>${escapar(fecha(x.creado))}</td><td>${escapar(x.nombre)}</td><td>${num(x.paginas)}</td><td>${escapar(x.error || '')}</td></tr>`).join('')}</tbody></table></div>
      <p class="cliente__nota">Quien lo subió lo reintenta desde Facturas › Cargar de su admin; las repetidas también se deciden allí.</p>` : ''}`;
}

// ── Puesta a punto (secretos, funciones y tareas) ──

function htmlPuesta(d, modulo, variables) {
  const secretos = d.secretos?.error ? null : [...(d.secretos?.[modulo] || []), ...(d.secretos?.comun || [])];
  const enEnv = (n) => Boolean(String(variables?.[n] ?? '').trim());
  const subibles = (secretos || []).filter((s) => !s.automatico && enEnv(s.nombre)).map((s) => s.nombre);
  const faltan = (secretos || []).filter((s) => s.obligatorio && !s.esta);
  const filasSecretos = secretos
    ? secretos.map((s) => `<tr><td><code>${escapar(s.nombre)}</code>${s.obligatorio ? '' : ' <small>(opcional)</small>'}</td>
        <td>${s.esta ? chip('Puesto', 'activo') : chip(s.obligatorio ? 'Falta' : 'No está', s.obligatorio ? 'dudas' : 'pausado')}</td>
        <td>${escapar(s.para)}${!s.esta && s.como ? `<br><small>Cómo sacarlo: ${escapar(s.como)}</small>` : ''}${s.automatico ? '<br><small>Lo pone el botón «Arreglar tareas programadas».</small>' : ''}</td>
        <td>${s.automatico ? '' : enEnv(s.nombre) ? '<small>En tu .env</small>' : '<small>No está en tu .env</small>'}</td></tr>`).join('')
    : '';
  const funciones = d.funciones?.error ? null : d.funciones?.[modulo] || [];
  const tareas = Array.isArray(d.tareas) ? d.tareas.filter((t) => t.modulo === modulo) : null;
  const faltanTareas = (d.faltanTareas || []).filter((n) => (modulo === 'rrss' ? n.startsWith('rrss-') : !n.startsWith('rrss-')));
  const vaultMal = d.vault && !d.vault.error && (!d.vault.projectUrl || !d.vault.secreto);
  const secretoTareas = (d.secretos?.comun || []).find((s) => s.nombre === 'OCR_TRABAJOS_SECRET');
  const tareasMal = vaultMal || (secretoTareas && !secretoTareas.esta);
  return `<h3>Puesta a punto ${faltan.length || tareasMal || faltanTareas.length ? chip('Le falta algo', 'dudas') : chip('Todo en su sitio', 'activo')}</h3>
    <p class="cliente__nota">Los secretos van en sus Edge Functions de Supabase. Para subirlos desde aquí, ponlos en tu .env con el prefijo del cliente (por ejemplo <code>CRISTALERIABV__META_APP_ID=…</code>), vuelve a cargar el .env y pulsa «Subir del .env». Aquí solo se ve si están, nunca su valor.</p>
    ${secretos ? `<div class="modulos__desliza"><table class="tabla-cliente"><thead><tr><th>Secreto</th><th>En Supabase</th><th>Para qué</th><th>.env</th></tr></thead><tbody>${filasSecretos}</tbody></table></div>`
    : `<div class="aviso">No se han podido leer sus secretos: ${escapar(d.secretos?.error || '')}</div>`}
    <div class="conexion__botones">
      <button type="button" class="btn btn--amber btn--mini" data-modulos-subir="${escapar(subibles.join(','))}"${subibles.length ? '' : ' disabled'}>Subir del .env${subibles.length ? ` (${subibles.length})` : ''}</button>
      <button type="button" class="btn btn--ghost btn--mini" data-modulos-arreglar${d.vault?.error ? ' disabled' : ''}>Arreglar tareas programadas</button>
    </div>
    <p class="cliente__nota">Tareas programadas: ${d.vault?.error ? escapar(d.vault.error) : vaultMal ? 'a su Vault le falta project_url u ocr_trabajos_secret, así que no se lanzan. Pulsa «Arreglar tareas programadas».' : 'Vault en orden.'}</p>
    ${tareas ? `<div class="modulos__desliza"><table class="tabla-cliente"><thead><tr><th>Tarea</th><th>Cada</th><th>Última vez</th><th>Resultado</th></tr></thead><tbody>
      ${tareas.map((t) => `<tr><td><code>${escapar(t.nombre)}</code>${t.activa ? '' : ' <small>(parada)</small>'}</td><td><code>${escapar(t.cuando)}</code></td><td>${escapar(fecha(t.ultima_vez))}</td>
        <td>${t.ultimo_estado ? chip(t.ultimo_estado === 'succeeded' ? 'Bien' : t.ultimo_estado === 'failed' ? 'Falló' : t.ultimo_estado, t.ultimo_estado === 'succeeded' ? 'activo' : 'dudas') : '—'}${t.mensaje && t.ultimo_estado !== 'succeeded' ? `<br><small>${escapar(t.mensaje)}</small>` : ''}</td></tr>`).join('')
      || '<tr><td colspan="4">Ninguna.</td></tr>'}</tbody></table></div>` : `<div class="aviso">${escapar(d.tareas?.error || 'No se han podido leer sus tareas.')}</div>`}
    ${faltanTareas.length ? `<div class="aviso">Faltan las tareas ${faltanTareas.map((n) => `<code>${escapar(n)}</code>`).join(', ')}. Se instalan al aplicar su migración en su base de datos.</div>` : ''}
    ${funciones ? `<p class="cliente__nota">Funciones: ${funciones.map((f) => `<code>${escapar(f.slug)}</code> ${f.esta ? chip(`v${f.version ?? '?'}`, f.estado === 'ACTIVE' ? 'activo' : 'dudas') : chip('sin desplegar', 'dudas')}`).join(' ')}</p>
      ${funciones.some((f) => !f.esta) ? '<div class="aviso">Hay funciones sin desplegar: se despliegan con la release del panel del cliente.</div>' : ''}`
    : `<div class="aviso">No se han podido leer sus funciones: ${escapar(d.funciones?.error || '')}</div>`}`;
}

// ── Montaje ──

function html(d, modulo, cliente) {
  if (!d.modulos?.[modulo]) return vacio(`Este cliente no tiene ${NOMBRE[modulo]} en su admin.`);
  const admin = enlace(cliente.datos?.adminUrl);
  const cuerpo = modulo === 'rrss' ? htmlRrss(d.rrss) : htmlFacturas(d.facturas);
  return `${cuerpo}
    <div class="conexion__botones modulos__acciones">${BOTONES[modulo].map(([t, texto]) => `<button type="button" class="btn btn--ghost btn--mini" data-modulos-lanzar="${t}">${escapar(texto)}</button>`).join('')}
      ${admin ? `<a class="btn btn--ghost btn--mini" href="${admin}${modulo === 'rrss' ? '/rrss' : '/facturas'}" target="_blank" rel="noopener">Abrir en su admin</a>` : ''}</div>
    <p class="modulos__mensaje" data-modulos-mensaje role="status" hidden></p>
    ${htmlPuesta(d, modulo, cliente.variables)}`;
}

async function leer(cliente, forzar) {
  const guardado = cache.get(cliente.prefijo);
  if (!forzar && guardado && Date.now() - guardado.cuando < CACHE_MS) return guardado.datos;
  const datos = await api('/api/superadmin', { method: 'POST', body: { accion: 'modulos', credenciales: cliente.credenciales } });
  cache.set(cliente.prefijo, { cuando: Date.now(), datos });
  return datos;
}

// Pinta la sección «rrss» o «facturas» de un cliente del .env dentro de `contenedor`.
// `esVigente()` dice si el usuario sigue en esta sección (para no pintar encima de otra).
export async function pintarModulo(contenedor, cliente, modulo, { forzar = false, esVigente = () => true } = {}) {
  contenedor.setAttribute('aria-busy', 'true');
  if (!contenedor.querySelector('.modulos')) contenedor.innerHTML = '<p class="cargando">Leyendo su Supabase…</p>';
  try {
    const d = await leer(cliente, forzar);
    if (!esVigente()) return;
    const caja = document.createElement('div');
    caja.className = 'modulos';
    caja.innerHTML = html(d, modulo, cliente);
    caja.addEventListener('click', (e) => alClic(e, caja, contenedor, cliente, modulo, esVigente));
    contenedor.replaceChildren(caja);
  } catch (error) {
    if (esVigente()) contenedor.innerHTML = `<div class="aviso"><strong>No se ha podido leer.</strong> ${escapar(error.message)}</div>`;
  } finally {
    if (esVigente()) contenedor.setAttribute('aria-busy', 'false');
  }
}

function mensaje(caja, texto, bien) {
  const m = caja.querySelector('[data-modulos-mensaje]');
  m.className = `modulos__mensaje ${bien ? 'enviada' : 'error'}`;
  m.textContent = texto;
  m.hidden = !texto;
}

async function alClic(e, caja, contenedor, cliente, modulo, esVigente) {
  const boton = e.target.closest('button');
  if (!boton || boton.disabled) return;
  const pedir = (accion, extra) => api('/api/superadmin', { method: 'POST', body: { accion, credenciales: cliente.credenciales, ...extra } });
  let hacer = null;
  if (boton.dataset.modulosLanzar) {
    hacer = async () => (await pedir('modulosLanzar', { tarea: boton.dataset.modulosLanzar })).mensaje;
  } else if (boton.dataset.modulosSubir) {
    const nombres = boton.dataset.modulosSubir.split(',').filter(Boolean);
    if (!confirm(`¿Poner en el Supabase de ${cliente.nombre} estos secretos de tu .env?\n\n${nombres.join('\n')}\n\nSi ya estaban, se cambian por el valor del .env.`)) return;
    const valores = Object.fromEntries(nombres.map((n) => [n, cliente.variables[n]]));
    hacer = async () => `Subidos: ${(await pedir('modulosSecretos', { valores })).subidos.join(', ')}. Las funciones los cogen en un minuto.`;
  } else if (boton.matches('[data-modulos-arreglar]')) {
    if (!confirm(`¿Dejar listas las tareas programadas de ${cliente.nombre}? Si falta el secreto de las tareas, se crea uno nuevo y se pone a la vez en su Vault y en sus funciones.`)) return;
    hacer = async () => (await pedir('modulosArreglar', {})).mensaje;
  }
  if (!hacer) return;
  boton.disabled = true;
  mensaje(caja, '');
  try {
    const texto = await hacer();
    if (!esVigente()) return;
    await pintarModulo(contenedor, cliente, modulo, { forzar: true, esVigente });
    const nueva = contenedor.querySelector('.modulos');
    if (nueva) mensaje(nueva, texto, true);
  } catch (error) {
    if (esVigente()) mensaje(caja, error.message, false);
  } finally {
    boton.disabled = false;
  }
}

export const olvidarModulos = () => cache.clear();
