// Portada de Clientes: todo lo que enseña la columna de un cliente, leído de una vez. Cada bloque va
// por su cuenta: null si el cliente no tiene ese módulo y { error } si no se ha podido leer, para que
// un fallo no deje la columna entera sin datos.
import { listarAuditoria } from './auditoria.js';
import { asistente, ecommerceResumen } from './casatomas.js';
import { ErrorCliente } from './clientes.js';
import { faltaMigracion, traficoDesglose, traficoPaginas } from './clientes-web.js';
import { gasto as leerGasto, totalesRecibo } from './gasto-clientes.js';
import { ErrorPeticion } from './http.js';

const DIAS = 30;
const MAX_SERVICIOS = 4;
const MAX_LISTA = 3; // títulos que se enseñan en cada tema
const TICKETS_ABIERTOS = ['nueva', 'en_analisis', 'aceptada'];
const GRAVEDADES = ['critico', 'error', 'aviso', 'info'];
const INCIDENCIAS_ABIERTAS = 'in.(nueva,abierta,reabierta)';

const diaMadrid = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d);
const sumarDias = (dia, n) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

async function bloque(leer) {
  try {
    return await leer();
  } catch (error) {
    if (faltaMigracion(error) || (error instanceof ErrorPeticion && error.estado === 404)) return null;
    if (error instanceof ErrorCliente) return { error: error.message };
    throw error;
  }
}

// Un detalle de más dentro de un bloque: si falta o falla, el bloque sale igual, sin él.
async function detalle(leer) {
  const r = await bloque(leer);
  return r?.error ? null : r;
}
const haceDias = (ahora, dias) => new Date(ahora.getTime() - dias * 86400000).toISOString();

// Los 30 días completos hasta ayer (como «Tráfico web») y los 30 de antes. Un cliente puede tener
// varias webs: se suman por día. Un día sin dato queda en null, no en cero.
async function visitas(db, ahora) {
  const hoy = diaMadrid(ahora);
  const desde = sumarDias(hoy, -DIAS);
  const [filas, paginas, desglose] = await Promise.all([
    db.rest(`trafico_web_diario?select=fecha,visitas&ruta=eq.*&fecha=gte.${sumarDias(hoy, -2 * DIAS)}&order=fecha.asc`),
    detalle(() => traficoPaginas(db, { dias: DIAS }, ahora)),
    detalle(() => traficoDesglose(db, { dias: DIAS }, ahora)),
  ]);
  const porDia = new Map();
  for (const f of filas || []) if (f.visitas != null) porDia.set(f.fecha, (porDia.get(f.fecha) || 0) + Number(f.visitas));
  const tramo = (inicio) => Array.from({ length: DIAS }, (_, i) => ({ fecha: sumarDias(inicio, i), visitas: porDia.get(sumarDias(inicio, i)) ?? null }));
  const sumar = (serie) => serie.reduce((s, d) => s + (d.visitas || 0), 0);
  const serie = tramo(desde);
  const antes = tramo(sumarDias(desde, -DIAS));
  const total = sumar(serie);
  const totalAntes = sumar(antes);
  // Solo se compara si los dos tramos están completos o casi: con días sin copiar, el % engañaría.
  const completo = (s) => s.filter((d) => d.visitas !== null).length >= DIAS - 2;
  const conDato = serie.filter((d) => d.visitas !== null).length;
  const primero = (lista) => (lista?.[0] ? { valor: lista[0].valor, pct: lista[0].pct } : null);
  return {
    total,
    serie,
    mediaDia: conDato ? Math.round(total / conDato) : null,
    paginas: (paginas || []).slice(0, MAX_LISTA).map((p) => ({ ruta: p.ruta, visitas: p.visitas })),
    dispositivo: primero(desglose?.dispositivos),
    procedencia: primero(desglose?.procedencias),
    cambioPct: totalAntes && completo(serie) && completo(antes) ? Math.round(((total - totalAntes) / totalAntes) * 100) : null,
  };
}

async function contarPor(db, tabla, columna, valores, filtro = '') {
  const cuentas = await Promise.all(valores.map((v) => db.contar(`${tabla}?select=id&${columna}=eq.${v}${filtro}`)));
  return { total: cuentas.reduce((s, n) => s + n, 0), partes: Object.fromEntries(valores.map((v, i) => [v, cuentas[i]])) };
}

async function tickets(db, ahora) {
  const abiertos = `estado=in.(${TICKETS_ABIERTOS.join(',')})`;
  const [cuenta, ultimos, urgentes, hechos30] = await Promise.all([
    contarPor(db, 'peticiones', 'estado', TICKETS_ABIERTOS),
    detalle(() => db.rest(`peticiones?select=titulo,created_at,creado_por_nombre&${abiertos}&order=created_at.desc&limit=${MAX_LISTA}`)),
    detalle(() => db.contar(`peticiones?select=id&${abiertos}&prioridad=in.(alta,urgente)`)),
    detalle(() => db.contar(`peticiones?select=id&estado=eq.hecha&estado_cambiado_en=gte.${haceDias(ahora, 30)}`)),
  ]);
  return { ...cuenta, urgentes, hechos30, ultimos: (ultimos || []).map((t) => ({ titulo: t.titulo, fecha: t.created_at, quien: t.creado_por_nombre || null })) };
}

async function incidencias(db, ahora) {
  const [cuenta, nuevas7, ...porGravedad] = await Promise.all([
    contarPor(db, 'web_incidencias', 'gravedad', GRAVEDADES, `&estado=${INCIDENCIAS_ABIERTAS}`),
    detalle(() => db.contar(`web_incidencias?select=id&estado=${INCIDENCIAS_ABIERTAS}&primera_vez=gte.${haceDias(ahora, 7)}`)),
    // Las más graves primero y, dentro de cada gravedad, las que han pasado hace menos.
    ...GRAVEDADES.map((g) => detalle(() => db.rest(`web_incidencias?select=titulo,gravedad,ocurrencias,ultima_vez&estado=${INCIDENCIAS_ABIERTAS}&gravedad=eq.${g}&order=ultima_vez.desc&limit=${MAX_LISTA}`))),
  ]);
  return { ...cuenta, nuevas7, peores: porGravedad.flatMap((l) => l || []).slice(0, MAX_LISTA).map((i) => ({ titulo: i.titulo, gravedad: i.gravedad, veces: i.ocurrencias, fecha: i.ultima_vez })) };
}

async function gasto(db, ahora) {
  const [g, recibos] = await Promise.all([
    leerGasto(db, { ahora }),
    detalle(() => db.rest('oficiososia_facturas?select=numero,documento&order=creado_en.desc&limit=1')),
  ]);
  if (!g?.informe) return null;
  const { totalEur, diferenciaEur, faltan, filas } = g.informe;
  return {
    mes: g.textoMes,
    totalEur,
    diferenciaEur,
    faltan,
    ia: g.ia ? { acumuladoEur: g.ia.acumuladoEur, proyeccionEur: g.ia.proyeccionEur } : null,
    recibo: recibos?.[0] ? { numero: recibos[0].numero, total: totalesRecibo(recibos[0].documento).total, fecha: recibos[0].documento?.fecha || null } : null,
    servicios: filas.filter((f) => f.totalEur > 0).slice(0, MAX_SERVICIOS).map((f) => ({ nombre: f.nombre, totalEur: f.totalEur })),
  };
}

async function resenas(db) {
  const [sinResponder, config, ultimas] = await Promise.all([
    db.contar('resenas?select=id&or=(respuesta.is.null,respuesta.eq.)'),
    bloque(() => db.rest('config_google_places?select=rating_promedio,total_resenas&limit=1')),
    detalle(() => db.rest('resenas?select=nombre_cliente,valoracion,comentario,fecha,respuesta&order=fecha.desc&limit=2')),
  ]);
  const c = Array.isArray(config) ? config[0] : null;
  return { ultimas: (ultimas || []).map((r) => ({ nombre: r.nombre_cliente, estrellas: r.valoracion, texto: r.comentario ? String(r.comentario).slice(0, 160) : '', fecha: r.fecha, respondida: Boolean(String(r.respuesta || '').trim()) })), sinResponder, media: c?.rating_promedio == null ? null : Number(c.rating_promedio), total: c?.total_resenas ?? null };
}

async function equipo(db, ahora) {
  const semana = haceDias(ahora, 7);
  const [usuarios, accesos] = await Promise.all([
    db.auth('admin/users?page=1&per_page=1000').then((r) => r?.users || []),
    bloque(async () => {
      const [accesos7, ultimo] = await Promise.all([
        db.contar(`audit_log?select=id&accion=eq.login&created_at=gte.${semana}`),
        db.rest('audit_log?select=created_at&accion=eq.login&order=created_at.desc&limit=1'),
      ]);
      return { accesos7, ultimoAcceso: ultimo?.[0]?.created_at || null };
    }),
  ]);
  // Los últimos en entrar: su nombre o lo de antes de la @ de su correo.
  const entraron = usuarios.filter((u) => u.last_sign_in_at)
    .sort((a, b) => String(b.last_sign_in_at).localeCompare(String(a.last_sign_in_at))).slice(0, MAX_LISTA)
    .map((u) => ({ nombre: u.user_metadata?.nombre || u.user_metadata?.full_name || String(u.email || '').split('@')[0] || 'Sin nombre', fecha: u.last_sign_in_at }));
  return { usuarios: usuarios.length, entraron, accesos7: accesos?.accesos7 ?? null, ultimoAcceso: accesos?.ultimoAcceso ?? null };
}

// Lo que cambia su equipo en el admin (los mismos movimientos que «Auditoría»).
async function actividad(db, ahora) {
  const hoy = ahora.toISOString().slice(0, 10);
  const a = await listarAuditoria(db, { tipo: 'cambios', desde: sumarDias(hoy, -6), hasta: hoy });
  if (!a) return null;
  return { cambios7: a.total, ultimos: a.entradas.slice(0, MAX_LISTA).map(({ fecha, quien, accion, tipo, tabla, nombre, reversion }) => ({ fecha, quien, accion, tipo, tabla, nombre, reversion })) };
}

// Módulos que solo tiene alguno: la tienda y el teléfono de Casa Tomás, y las facturas y las redes de
// Cristalería BV. En los demás sale null.
async function tienda(db, ahora) {
  const t = await ecommerceResumen(db, { ahora });
  return { hoy: t.hoy, semana: t.semana, mes: t.mes, ticketMedio: t.ticketMedio, pendientes: t.pendientes, stockBajo: t.stockBajo.length, masVendidos: t.masVendidos.slice(0, MAX_LISTA).map(({ nombre, unidades }) => ({ nombre, unidades })) };
}

async function telefono(db) {
  const { config, metricas: m, dias } = await asistente(db, { dias: 7 });
  return { modo: config.modo, dias, llamadas: m.total, duracionMedia: m.duracionMedia, reservasPct: m.reservas, transferidasPct: m.transferidas, costeEur: m.costeEur };
}

async function facturas(db, ahora) {
  const mes = `${diaMadrid(ahora).slice(0, 7)}-01`;
  const mes30 = haceDias(ahora, 30);
  // Sin lecturas con IA (ocr_trabajos) no es este módulo, aunque el cliente tenga una tabla «facturas».
  const [fallidas30, total, delMes, sinRevisar, sinClasificar] = await Promise.all([
    db.contar(`ocr_trabajos?select=id&estado=eq.fallido&created_at=gte.${mes30}`),
    db.contar('facturas?select=id'),
    db.contar(`facturas?select=id&created_at=gte.${mes}`),
    db.contar('facturas?select=id&verificada=not.is.true'),
    detalle(() => db.contar('productos_factura?select=id&producto_id=is.null')),
  ]);
  return { total, delMes, sinRevisar, fallidas30, sinClasificar };
}

async function redes(db, ahora) {
  const [publicadas30, programadas, conError, seguidores, cuenta, proximas] = await Promise.all([
    db.contar(`rrss_piezas?select=id&publicada_at=gte.${haceDias(ahora, 30)}`),
    db.contar('rrss_programaciones?select=id&estado=eq.programada'),
    db.contar('rrss_piezas?select=id&estado=eq.error'),
    detalle(() => db.rest('rrss_metricas_cuenta?select=seguidores&red=eq.instagram&order=fecha.desc&limit=1')),
    detalle(() => db.rest('rrss_meta_cuenta?select=estado,ig_usuario&id=eq.1')),
    detalle(() => db.rest('rrss_programaciones?select=red,programada_para&estado=eq.programada&order=programada_para.asc&limit=1')),
  ]);
  return { publicadas30, programadas, conError, seguidores: seguidores?.[0]?.seguidores ?? null, cuenta: cuenta?.[0]?.ig_usuario || null, proxima: proximas?.[0]?.programada_para || null };
}

export async function portada(db, ahora = new Date()) {
  const [v, t, i, g, r, a, ti, te, f, re, e] = await Promise.all([
    bloque(() => visitas(db, ahora)),
    bloque(() => tickets(db, ahora)),
    bloque(() => incidencias(db, ahora)),
    bloque(() => gasto(db, ahora)),
    bloque(() => resenas(db)),
    bloque(() => actividad(db, ahora)),
    bloque(() => tienda(db, ahora)),
    bloque(() => telefono(db)),
    bloque(() => facturas(db, ahora)),
    bloque(() => redes(db, ahora)),
    // Sin bloque: si no responde ni la lista de usuarios, la clave o la base fallan y se dice arriba.
    equipo(db, ahora),
  ]);
  return { visitas: v, tickets: t, incidencias: i, gasto: g, tienda: ti, telefono: te, facturas: f, redes: re, resenas: r, equipo: e, actividad: a };
}
