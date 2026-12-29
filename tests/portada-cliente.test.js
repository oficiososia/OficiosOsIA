// Portada de Clientes: lo que se lee de cada cliente y cómo se pinta su columna.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCliente } from '../lib/clientes.js';
import { portada } from '../lib/portada-cliente.js';
import { htmlPortada } from '../site/panel/portada-clientes.js';

const AHORA = new Date('2026-12-29T10:00:00Z');
const diaAtras = (n) => new Date(Date.parse('2026-12-29T00:00:00Z') - n * 86400000).toISOString().slice(0, 10);
const noExiste = (t) => new ErrorCliente(404, `relation "public.${t}" does not exist`);

function dbFalsa({ trafico = [], cuentas = {}, tablas = {}, fallos = {} } = {}) {
  const mirar = (ruta) => { const t = ruta.split('?')[0]; if (fallos[t]) throw fallos[t]; return t; };
  return {
    rest: async (ruta) => {
      const t = mirar(ruta);
      if (t === 'trafico_web_diario') return trafico;
      if (t in tablas) return tablas[t];
      throw noExiste(t);
    },
    contar: async (ruta) => {
      mirar(ruta);
      const clave = Object.keys(cuentas).find((k) => ruta.includes(k));
      if (!clave) throw noExiste(ruta.split('?')[0]);
      return cuentas[clave];
    },
    auth: async () => ({ users: [{}, {}] }),
  };
}

test('suma las webs por día, no cuenta hoy y compara con los 30 días de antes', async () => {
  const trafico = [{ fecha: diaAtras(0), visitas: 999 }];
  for (let i = 1; i <= 60; i += 1) trafico.push({ fecha: diaAtras(i), visitas: i <= 30 ? 8 : 5 }, { fecha: diaAtras(i), visitas: i <= 30 ? 4 : 5 });
  const { visitas } = await portada(dbFalsa({ trafico }), AHORA);
  assert.equal(visitas.total, 360);
  assert.equal(visitas.serie.length, 30);
  assert.equal(visitas.serie.at(-1).fecha, diaAtras(1));
  assert.equal(visitas.cambioPct, 20);
});

test('con días sin copiar no da porcentaje y los deja en null', async () => {
  const { visitas } = await portada(dbFalsa({ trafico: [{ fecha: diaAtras(2), visitas: 7 }, { fecha: diaAtras(40), visitas: 3 }] }), AHORA);
  assert.equal(visitas.total, 7);
  assert.equal(visitas.cambioPct, null);
  assert.equal(visitas.serie.at(-1).visitas, null);
});

test('cuenta por estado y gravedad; un módulo que no está es null y un fallo no tapa lo demás', async () => {
  const p = await portada(dbFalsa({
    cuentas: { 'estado=eq.nueva': 9, 'estado=eq.en_analisis': 8, 'estado=eq.aceptada': 5, audit_log: 2 },
    tablas: { audit_log: [{ created_at: '2026-12-28T18:42:00Z' }] },
    fallos: { web_incidencias: new ErrorCliente(500, 'tiempo agotado') },
  }), AHORA);
  assert.deepEqual(p.tickets, { total: 22, partes: { nueva: 9, en_analisis: 8, aceptada: 5 } });
  assert.deepEqual(p.incidencias, { error: 'tiempo agotado' });
  assert.equal(p.gasto, null);
  assert.equal(p.resenas, null);
  assert.deepEqual(p.equipo, { usuarios: 2, accesos7: 2, ultimoAcceso: '2026-12-28T18:42:00Z' });
});

test('la portada enlaza cada celda con su sección y escapa lo que viene de fuera', async () => {
  const cliente = { prefijo: 'CASATOMAS', nombre: 'Casa <b>', datos: { web: 'javascript:alert(1)', adminUrl: 'https://admin.es' } };
  const datos = await portada(dbFalsa({ cuentas: { 'estado=eq.nueva': 1, 'estado=eq.en_analisis': 0, 'estado=eq.aceptada': 0 } }), AHORA);
  const html = htmlPortada([cliente, { prefijo: 'OTRO', nombre: 'Otro', datos: {} }], new Map([['CASATOMAS', { portada: datos }], ['OTRO', { error: '<i>mal</i>' }]]), 'informe');
  assert.ok(html.includes('href="#clientes/CASATOMAS/tickets"'));
  assert.ok(html.includes('href="#paneles/CASATOMAS/usuarios"'));
  assert.ok(html.includes('No tiene este módulo'));
  assert.ok(html.includes('&lt;i&gt;mal&lt;/i&gt;'));
  assert.ok(!html.includes('Casa <b>') && !html.includes('javascript:'));
});
