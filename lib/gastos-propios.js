// Lo que gastan los proyectos propios, OficiosOsIA y Nexo: salen junto a los clientes en Clientes ›
// Control de gasto. Como no tienen un admin con sus servicios, se apuntan a mano en la base del panel
// (sql/gastos-propios.sql). A eso se suma lo gastado este mes en la API de Claude por la cuenta de
// «APIs» que se llame como el proyecto.
import { cuentasConfiguradas, gastoCuenta } from './gasto-claude.js';
import { aEur, CAMBIO_POR_DEFECTO, mesAnterior } from './gasto-clientes.js';
import { ErrorPeticion } from './http.js';
import { ErrorBase, eq, rest } from './supabase.js';

export const PROPIOS = [{ id: 'oficiososia', nombre: 'OficiosOsIA' }, { id: 'nexo', nombre: 'Nexo' }];
const CICLOS = ['mensual', 'anual', 'puntual'];
const MONEDAS = ['EUR', 'USD'];
const COLUMNAS = 'id,proyecto,nombre,importe,moneda,ciclo,desde,hasta';
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const r2 = (n) => Math.round(n * 100) / 100;
const diaMadrid = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
const clave = (nombre) => String(nombre).toLowerCase().replace(/[^a-z0-9]/g, '');

// Mientras no se pegue sql/gastos-propios.sql, la tabla no existe.
const sinTabla = (error) => error instanceof ErrorBase && error.estado === 404;
async function conTabla(hacer) {
  try {
    return await hacer();
  } catch (error) {
    if (sinTabla(error)) throw new ErrorPeticion('Falta crear su tabla: pega sql/gastos-propios.sql en el SQL Editor de Supabase.', 409);
    throw error;
  }
}

// Lo que cuesta un gasto en un mes (AAAA-MM), en euros; null si ese mes no cuenta.
export function costeEnMes(g, mes) {
  const desde = String(g.desde).slice(0, 7);
  const importe = aEur(Number(g.importe), g.moneda, CAMBIO_POR_DEFECTO);
  if (g.ciclo === 'puntual') return desde === mes ? importe : null;
  if (desde > mes || (g.hasta && String(g.hasta).slice(0, 7) < mes)) return null;
  return g.ciclo === 'anual' ? importe / 12 : importe;
}

export function resumirPropio(gastos, mes, claude = null) {
  const deMes = (m) => gastos.map((g) => ({ nombre: g.nombre, totalEur: costeEnMes(g, m) })).filter((s) => s.totalEur !== null);
  const servicios = deMes(mes);
  const antes = deMes(mesAnterior(mes));
  const suma = (lista) => lista.reduce((t, s) => t + s.totalEur, 0);
  const conClaude = claude && !claude.error;
  // De Claude solo se lee el mes en curso: con él en el total, compararlo con el anterior engañaría.
  const diferenciaEur = conClaude || !antes.length ? null : r2(suma(servicios) - suma(antes));
  if (conClaude && claude.total) servicios.push({ nombre: 'API de Claude', totalEur: aEur(claude.total, 'USD', CAMBIO_POR_DEFECTO) });
  return {
    mes,
    totalEur: r2(suma(servicios)),
    diferenciaEur,
    faltan: 0,
    servicios: servicios.map((s) => ({ ...s, totalEur: r2(s.totalEur) })).sort((a, b) => b.totalEur - a.totalEur),
    ia: null,
    recibo: null,
  };
}

export async function leerPropios(ahora = new Date()) {
  const hoy = diaMadrid(ahora);
  const mes = hoy.slice(0, 7);
  const cuentas = cuentasConfiguradas();
  const [gastos, ...deClaude] = await Promise.all([
    rest(`gastos_propios?select=${COLUMNAS}&order=creado_en.asc`).catch((error) => { if (sinTabla(error)) return null; throw error; }),
    ...PROPIOS.map((p) => {
      const cuenta = cuentas.find((c) => clave(c.nombre) === p.id);
      return cuenta ? gastoCuenta(cuenta, { ahora }) : null;
    }),
  ]);
  return {
    disponible: gastos !== null,
    proyectos: PROPIOS.map((p, i) => {
      const suyos = (gastos || []).filter((g) => g.proyecto === p.id);
      return {
        ...p,
        gasto: resumirPropio(suyos, mes, deClaude[i]),
        avisoClaude: deClaude[i]?.error || null,
        // Los que siguen contando, para editarlos.
        apuntados: suyos.filter((g) => costeEnMes(g, mes) !== null).map((g) => ({ id: g.id, nombre: g.nombre, importe: Number(g.importe), moneda: g.moneda, ciclo: g.ciclo, desde: g.desde, hasta: g.hasta })),
      };
    }),
  };
}

export function validarGasto(c, ahora = new Date()) {
  const nombre = String(c?.nombre || '').trim();
  const importe = Number(String(c?.importe ?? '').trim().replace(',', '.'));
  if (!PROPIOS.some((p) => p.id === c?.proyecto)) throw new ErrorPeticion('Ese proyecto no existe.');
  if (!nombre || nombre.length > 80) throw new ErrorPeticion('Escribe en qué se gasta (80 letras como mucho).');
  if (!Number.isFinite(importe) || importe < 0.01 || importe > 999999) throw new ErrorPeticion('El importe tiene que ser un número mayor que cero, por ejemplo 20,50.');
  if (!MONEDAS.includes(c.moneda)) throw new ErrorPeticion('La moneda tiene que ser euros o dólares.');
  if (!CICLOS.includes(c.ciclo)) throw new ErrorPeticion('Di si se paga cada mes, cada año o una sola vez.');
  return { proyecto: c.proyecto, nombre, importe: r2(importe), moneda: c.moneda, ciclo: c.ciclo, desde: diaMadrid(ahora) };
}

const validarId = (id) => { if (!ID.test(String(id))) throw new ErrorPeticion('Ese gasto no existe.'); return id; };
const unaFila = (filas) => { if (!filas?.length) throw new ErrorPeticion('Ese gasto ya no está.', 404); };

export const apuntar = (cuerpo, usuario) => conTabla(() => rest('gastos_propios', { method: 'POST', body: { ...validarGasto(cuerpo), creado_por: usuario } }));
// De baja: este mes todavía cuenta y desde el que viene ya no.
export const darDeBaja = async (id) => unaFila(await conTabla(() => rest(`gastos_propios?id=${eq(validarId(id))}`, { method: 'PATCH', body: { hasta: diaMadrid(new Date()) }, prefer: 'return=representation' })));
export const borrar = async (id) => unaFila(await conTabla(() => rest(`gastos_propios?id=${eq(validarId(id))}`, { method: 'DELETE', prefer: 'return=representation' })));
