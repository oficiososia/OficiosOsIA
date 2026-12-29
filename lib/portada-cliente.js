// Portada de Clientes: todo lo que enseña la columna de un cliente, leído de una vez. Cada bloque va
// por su cuenta: null si el cliente no tiene ese módulo y { error } si no se ha podido leer, para que
// un fallo no deje la columna entera sin datos.
import { ErrorCliente } from './clientes.js';
import { faltaMigracion } from './clientes-web.js';
import { gasto as leerGasto } from './gasto-clientes.js';

const DIAS = 30;
const MAX_SERVICIOS = 4;
const TICKETS_ABIERTOS = ['nueva', 'en_analisis', 'aceptada'];
const GRAVEDADES = ['critico', 'error', 'aviso', 'info'];
const INCIDENCIAS_ABIERTAS = 'in.(nueva,abierta,reabierta)';

const diaMadrid = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d);
const sumarDias = (dia, n) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

async function bloque(leer) {
  try {
    return await leer();
  } catch (error) {
    if (faltaMigracion(error)) return null;
    if (error instanceof ErrorCliente) return { error: error.message };
    throw error;
  }
}

// Los 30 días completos hasta ayer (como «Tráfico web») y los 30 de antes. Un cliente puede tener
// varias webs: se suman por día. Un día sin dato queda en null, no en cero.
async function visitas(db, ahora) {
  const hoy = diaMadrid(ahora);
  const desde = sumarDias(hoy, -DIAS);
  const filas = await db.rest(`trafico_web_diario?select=fecha,visitas&ruta=eq.*&fecha=gte.${sumarDias(hoy, -2 * DIAS)}&order=fecha.asc`);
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
  return { total, serie, cambioPct: totalAntes && completo(serie) && completo(antes) ? Math.round(((total - totalAntes) / totalAntes) * 100) : null };
}

async function contarPor(db, tabla, columna, valores, filtro = '') {
  const cuentas = await Promise.all(valores.map((v) => db.contar(`${tabla}?select=id&${columna}=eq.${v}${filtro}`)));
  return { total: cuentas.reduce((s, n) => s + n, 0), partes: Object.fromEntries(valores.map((v, i) => [v, cuentas[i]])) };
}

async function gasto(db, ahora) {
  const g = await leerGasto(db, { ahora });
  if (!g?.informe) return null;
  const { totalEur, diferenciaEur, faltan, filas } = g.informe;
  return {
    mes: g.textoMes,
    totalEur,
    diferenciaEur,
    faltan,
    servicios: filas.filter((f) => f.totalEur > 0).slice(0, MAX_SERVICIOS).map((f) => ({ nombre: f.nombre, totalEur: f.totalEur })),
  };
}

async function resenas(db) {
  const [sinResponder, config] = await Promise.all([
    db.contar('resenas?select=id&or=(respuesta.is.null,respuesta.eq.)'),
    bloque(() => db.rest('config_google_places?select=rating_promedio,total_resenas&limit=1')),
  ]);
  const c = Array.isArray(config) ? config[0] : null;
  return { sinResponder, media: c?.rating_promedio == null ? null : Number(c.rating_promedio), total: c?.total_resenas ?? null };
}

async function equipo(db, ahora) {
  const semana = new Date(ahora.getTime() - 7 * 86400000).toISOString();
  const [usuarios, accesos] = await Promise.all([
    db.auth('admin/users?page=1&per_page=1000').then((r) => (r?.users || []).length),
    bloque(async () => {
      const [accesos7, ultimo] = await Promise.all([
        db.contar(`audit_log?select=id&accion=eq.login&created_at=gte.${semana}`),
        db.rest('audit_log?select=created_at&accion=eq.login&order=created_at.desc&limit=1'),
      ]);
      return { accesos7, ultimoAcceso: ultimo?.[0]?.created_at || null };
    }),
  ]);
  return { usuarios, accesos7: accesos?.accesos7 ?? null, ultimoAcceso: accesos?.ultimoAcceso ?? null };
}

export async function portada(db, ahora = new Date()) {
  const [v, tickets, incidencias, g, r, e] = await Promise.all([
    bloque(() => visitas(db, ahora)),
    bloque(() => contarPor(db, 'peticiones', 'estado', TICKETS_ABIERTOS)),
    bloque(() => contarPor(db, 'web_incidencias', 'gravedad', GRAVEDADES, `&estado=${INCIDENCIAS_ABIERTAS}`)),
    bloque(() => gasto(db, ahora)),
    bloque(() => resenas(db)),
    // Sin bloque: si no responde ni la lista de usuarios, la clave o la base fallan y se dice arriba.
    equipo(db, ahora),
  ]);
  return { visitas: v, tickets, incidencias, gasto: g, resenas: r, equipo: e };
}
