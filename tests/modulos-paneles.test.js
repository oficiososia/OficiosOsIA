// Paneles → Control paneles: los interruptores de cada admin de cliente se leen y se guardan en su
// `admin_feature_toggles` igual que lo hace el Control del Panel de su Super Admin.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cambiarModulo, catalogoDe, controlPanel, montarControl, valorInterruptor, CATALOGOS } from '../lib/modulos-paneles.js';

const TOMAS = { nombre: 'Casa Tomás' };
const CRISTAL = { nombre: 'Cristalería BV' };

// Base del cliente de mentira: guarda lo que se le manda como hace PostgREST con merge-duplicates.
function dbFalsa(filas = []) {
  const tabla = filas.map((f) => ({ ...f }));
  const llamadas = [];
  return {
    tabla,
    llamadas,
    async rest(ruta, opciones = {}) {
      llamadas.push({ ruta, ...opciones });
      if (opciones.method === 'POST') {
        assert.equal(ruta, 'admin_feature_toggles?on_conflict=section_key');
        assert.match(opciones.prefer, /resolution=merge-duplicates/);
        for (const nueva of opciones.body) {
          const vieja = tabla.find((f) => f.section_key === nueva.section_key);
          if (vieja) Object.assign(vieja, nueva); else tabla.push({ ...nueva });
        }
        return null;
      }
      return tabla.map(({ section_key, label, enabled, updated_at }) => ({ section_key, label, enabled, updated_at }));
    },
  };
}

test('reconoce el admin por el nombre o, si no, por sus módulos', () => {
  assert.equal(catalogoDe(TOMAS).id, 'casatomas');
  assert.equal(catalogoDe({ nombre: 'CASA TOMAS Crevillent' }).id, 'casatomas');
  assert.equal(catalogoDe(CRISTAL).id, 'cristaleriabv');
  assert.equal(catalogoDe({ nombre: 'Otro' }, [{ section_key: 'reservas' }]).id, 'casatomas');
  assert.equal(catalogoDe({ nombre: 'Otro' }, [{ section_key: 'presupuestos' }]).id, 'cristaleriabv');
  assert.equal(catalogoDe({ nombre: 'Otro' }, []), null);
});

test('sin fila está encendido, y RRSS y Subir albaranes heredan de Newsletter y Facturas', () => {
  const c = CATALOGOS.casatomas;
  assert.equal(valorInterruptor(c, 'reservas', []), true);
  assert.equal(valorInterruptor(c, 'rrss', [{ section_key: 'marketing', enabled: false }]), false);
  assert.equal(valorInterruptor(c, 'rrss', [{ section_key: 'marketing', enabled: false }, { section_key: 'rrss', enabled: true }]), true);
  assert.equal(valorInterruptor(c, 'albaranes', [{ section_key: 'facturas', enabled: false }]), false);
});

test('Casa Tomás: interruptor de equipo y de menú, y los módulos del Super Admin', async () => {
  const db = dbFalsa([
    { section_key: 'reservas', label: 'Reservas', enabled: false, updated_at: '2026-12-01T10:00:00Z' },
    { section_key: 'superadmin:logs', label: 'Logs · menú del super admin', enabled: false, updated_at: '2026-12-02T10:00:00Z' },
    { section_key: 'espacios', label: 'Espacios', enabled: true, updated_at: null },
    { section_key: 'equipo:logs', label: 'Logs · dado al equipo', enabled: false, updated_at: null },
  ]);
  const c = await controlPanel(db, TOMAS);
  assert.equal(c.catalogo.id, 'casatomas');
  const reservas = c.modulos.find((m) => m.clave === 'reservas');
  assert.deepEqual(reservas.interruptores.map((i) => [i.tipo, i.clave, i.activo]), [['equipo', 'reservas', false], ['menu', 'superadmin:reservas', true]]);
  const dashboard = c.modulos.find((m) => m.clave === 'dashboard');
  assert.deepEqual(dashboard.interruptores.map((i) => i.tipo), ['menu']);
  assert.match(dashboard.motivo, /portada/);
  assert.deepEqual(c.modulos.find((m) => m.clave === 'avisos').interruptores, []);
  assert.deepEqual(c.superAdmin.find((m) => m.clave === 'control_panel').interruptores, []);
  assert.equal(c.superAdmin.find((m) => m.clave === 'logs').interruptores[0].activo, false);
  // «espacios» (la fila vieja del Admin Panel) sale en «otros»; «equipo:…» no se enseña.
  assert.deepEqual(c.otros.map((o) => o.clave), ['espacios']);
  assert.equal(c.cuenta.desactivables, 10);
  assert.equal(c.cuenta.activos, 9);
  assert.equal(c.cuenta.ocultosMenu, 1);
  assert.equal(c.ultimoCambio, '2026-12-02T10:00:00Z');
});

test('Cristalería: solo el interruptor de equipo', () => {
  const c = montarControl(CRISTAL, [{ section_key: 'presupuestos', label: 'Presupuestos', enabled: false }]);
  assert.equal(c.catalogo.conMenu, false);
  assert.equal(c.superAdmin.length, 0);
  assert.ok(c.modulos.flatMap((m) => m.interruptores).every((i) => i.tipo === 'equipo'));
  assert.equal(c.modulos.find((m) => m.clave === 'presupuestos').interruptores[0].activo, false);
});

test('apagar Newsletter guarda antes el valor de RRSS, que aún no tenía fila (como el admin)', async () => {
  const db = dbFalsa([]);
  const c = await cambiarModulo(db, TOMAS, { clave: 'marketing', activo: false });
  const post = db.llamadas.find((l) => l.method === 'POST');
  assert.deepEqual(post.body.map((f) => [f.section_key, f.enabled]), [['marketing', false], ['rrss', true]]);
  assert.equal(post.body[0].label, 'Newsletter');
  assert.equal(post.body[0].updated_by, null);
  assert.equal(c.modulos.find((m) => m.clave === 'marketing').interruptores[0].activo, false);
  assert.equal(c.modulos.find((m) => m.clave === 'rrss').interruptores[0].activo, true);
});

test('quitar del menú del super admin usa la clave superadmin:… con su etiqueta', async () => {
  const db = dbFalsa([]);
  await cambiarModulo(db, TOMAS, { clave: 'superadmin:resenas', activo: false });
  assert.deepEqual(db.tabla.map((f) => [f.section_key, f.label, f.enabled]), [['superadmin:resenas', 'Reseñas Google · menú del super admin', false]]);
});

test('no deja tocar lo que el admin no deja tocar', async () => {
  const db = dbFalsa([]);
  await assert.rejects(cambiarModulo(db, TOMAS, { clave: 'dashboard', activo: false }), /no se puede apagar/);
  await assert.rejects(cambiarModulo(db, TOMAS, { clave: 'superadmin:control_panel', activo: false }), /no se puede quitar del menú/);
  await assert.rejects(cambiarModulo(db, CRISTAL, { clave: 'superadmin:facturas', activo: false }), /no tiene interruptor de menú/);
  await assert.rejects(cambiarModulo(db, TOMAS, { clave: 'equipo:logs', activo: true }), /Dar al equipo/);
  await assert.rejects(cambiarModulo(db, TOMAS, { clave: 'inventado', activo: false }), /no existe/);
  await assert.rejects(cambiarModulo(db, TOMAS, { clave: 'reservas' }), /enciende o se apaga/);
  await assert.rejects(cambiarModulo(db, TOMAS, { clave: "x'; drop", activo: true }), /Falta el módulo/);
  assert.equal(db.llamadas.filter((l) => l.method === 'POST').length, 0);
});

test('un interruptor que solo está en la tabla (fuera del catálogo) también se puede cambiar', async () => {
  const db = dbFalsa([{ section_key: 'espacios', label: 'Espacios', enabled: true }]);
  const c = await cambiarModulo(db, TOMAS, { clave: 'espacios', activo: false });
  assert.equal(db.tabla[0].enabled, false);
  assert.equal(c.otros[0].activo, false);
});
