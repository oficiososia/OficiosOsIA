// Paneles → «Control paneles»: los módulos de cada admin de cliente, encendidos o apagados desde
// OficiosOsIA, igual que en el «Control del Panel» del Super Admin de cada cliente.
//
// Todo se guarda en la tabla `admin_feature_toggles` del Supabase del cliente (la misma que lee su
// admin para pintar el menú y proteger las rutas):
//   · `<clave>`              → ¿lo ve el equipo? Sin fila, sí (o lo que valga el módulo del que hereda).
//   · `superadmin:<clave>`   → ¿sale en el menú del super admin? Sin fila, sí. Solo Casa Tomás lo tiene.
// El admin del cliente lee la tabla al entrar y al abrir su Control del Panel, así que un cambio
// hecho aquí se ve en cuanto el usuario recarga o vuelve a entrar.
//
// Los catálogos son copia de los de cada repositorio (no se pueden leer en vivo porque son
// TypeScript dentro del código del admin):
//   · Casa Tomás:      restcasatomascrevillent/admin-casatomas   src/lib/modulosPanel.ts y modulosSuperAdmin.ts
//   · Cristalería BV:  pablocandela15-droid/admin-cristaleriabv  src/lib/modulosPanel.ts
// Si en un admin se añade un módulo, hay que añadirlo aquí también. Mientras no se añada, sale
// abajo en «Otros interruptores guardados» si ya tiene fila en la tabla.
import { ErrorPeticion } from './http.js';

export const PREFIJO_MENU = 'superadmin:';
export const PREFIJO_EQUIPO = 'equipo:';

const CASA_TOMAS = {
  id: 'casatomas',
  nombre: 'Casa Tomás',
  // Casa Tomás tiene además el interruptor «En tu menú» (menú del super admin, 15/12/2026).
  conMenu: true,
  grupos: [
    { id: 'dia', titulo: 'Día a día' },
    { id: 'web', titulo: 'Web y clientes' },
    { id: 'gestion', titulo: 'Compras y equipo' },
    { id: 'ayuda', titulo: 'Ayuda y cuenta' },
  ],
  modulos: [
    { clave: 'dashboard', nombre: 'Dashboard', grupo: 'dia', ruta: '/dashboard', enMenu: true, desactivable: false, descripcion: 'Resumen del día: reservas de hoy, avisos y cifras principales.', motivo: 'Es la portada del panel: ahí se lleva a quien entra en un módulo desactivado.' },
    { clave: 'reservas', nombre: 'Reservas', grupo: 'dia', ruta: '/reservas', enMenu: true, desactivable: true, descripcion: 'Libro de reservas, mesas, llegadas y calendario.' },
    { clave: 'gestion_web', nombre: 'Gestor Web', grupo: 'web', ruta: '/gestion-web', enMenu: true, desactivable: true, descripcion: 'Carta, novedades, menús y tapas de la web (y aplicar el precio sugerido desde Telegram).' },
    { clave: 'marketing', nombre: 'Newsletter', grupo: 'web', ruta: '/marketing', enMenu: true, desactivable: true, descripcion: 'Envíos de la newsletter y sus suscriptores.' },
    { clave: 'rrss', nombre: 'RRSS', grupo: 'web', ruta: '/rrss', enMenu: true, desactivable: true, heredaDe: 'marketing', descripcion: 'Instagram, Facebook y el editor IA de fotos y vídeos (y los encargos de la agencia).' },
    { clave: 'cheques', nombre: 'Cheques', grupo: 'web', ruta: '/cheques', enMenu: true, desactivable: true, descripcion: 'Venta, consulta y canje de cheques regalo.' },
    { clave: 'tienda', nombre: 'Tienda', grupo: 'web', ruta: '/tienda', enMenu: true, desactivable: true, descripcion: 'Vinos de la tienda de la web (escaparate: se compran en el restaurante).' },
    { clave: 'facturas', nombre: 'Facturas', grupo: 'gestion', ruta: '/facturas', enMenu: true, desactivable: true, descripcion: 'Facturas de proveedores, su lectura automática, márgenes y la IA de compras.' },
    { clave: 'albaranes', nombre: 'Subir albaranes', grupo: 'gestion', ruta: '/albaranes', enMenu: true, desactivable: true, heredaDe: 'facturas', descripcion: 'Pantalla del móvil para subir fotos de albaranes (tipo de usuario «Albaranes»).' },
    { clave: 'usuarios', nombre: 'Usuarios', grupo: 'gestion', ruta: '/usuarios', enMenu: true, desactivable: true, descripcion: 'Consulta de usuarios y sus permisos.' },
    { clave: 'peticiones', nombre: 'Nueva petición', grupo: 'ayuda', ruta: '/peticiones', enMenu: true, desactivable: true, descripcion: 'Reportar errores, pedir mejoras o preguntar dudas, y ver cómo van (tú las ves en Tickets).' },
    { clave: 'ayuda', nombre: 'Ayuda', grupo: 'ayuda', ruta: '/ayuda', enMenu: true, desactivable: false, descripcion: 'Centro de ayuda con guías y vídeos de cada sección.', motivo: 'Es la página de reserva: ahí va quien no puede ver ninguna otra.' },
    { clave: 'avisos', nombre: 'Avisos', grupo: 'ayuda', ruta: '/avisos', enMenu: false, desactivable: false, descripcion: 'Historial de avisos de la campana de arriba y de los botones de aviso de cada sección.', motivo: 'La campana y los avisos de cada sección llevan aquí.' },
    { clave: 'mi_cuenta', nombre: 'Mi cuenta', grupo: 'ayuda', ruta: null, enMenu: false, desactivable: false, descripcion: 'Datos de cada usuario, sus permisos y el cambio de contraseña (pie del menú).', motivo: 'Cada usuario necesita poder cambiar su contraseña.' },
  ],
  gruposSuperAdmin: [
    { id: 'administracion', titulo: 'Administración' },
    { id: 'costes', titulo: 'Costes' },
    { id: 'web', titulo: 'Web y clientes' },
    { id: 'mas', titulo: 'Más módulos' },
  ],
  superAdmin: [
    { clave: 'control_panel', nombre: 'Control del Panel', grupo: 'administracion', ruta: '/super-admin', ocultable: false, descripcion: 'Qué módulos ve el equipo y cuáles ves tú en cada menú.', motivo: 'Desde ahí se vuelven a poner los módulos que quites.' },
    { clave: 'sa_usuarios', nombre: 'Usuarios', grupo: 'administracion', ruta: '/super-admin/usuarios', ocultable: true, descripcion: 'Alta de usuarios, tipos de usuario y permisos por sección.' },
    { clave: 'auditoria', nombre: 'Auditoría', grupo: 'administracion', ruta: '/super-admin/auditoria', ocultable: true, descripcion: 'Quién cambió qué en el panel, con opción de deshacer.' },
    { clave: 'informes', nombre: 'Informes', grupo: 'administracion', ruta: '/super-admin/informes', ocultable: true, descripcion: 'Todos los informes del panel en un sitio.' },
    { clave: 'tickets', nombre: 'Tickets', grupo: 'administracion', ruta: '/super-admin/tickets', ocultable: true, descripcion: 'Peticiones de los usuarios del panel, analizadas por la IA.' },
    { clave: 'gestor_gasto', nombre: 'Gestor Gasto', grupo: 'costes', ruta: '/super-admin/gestor-gasto', ocultable: true, descripcion: 'Gastos del restaurante por categoría y mes.' },
    { clave: 'servicios', nombre: 'Servicios', grupo: 'costes', ruta: '/super-admin/servicios', ocultable: true, descripcion: 'Servicios contratados y sus costes (incluida la IA).' },
    { clave: 'trafico_web', nombre: 'Tráfico web', grupo: 'web', ruta: '/super-admin/trafico-web', ocultable: true, descripcion: 'Visitas y comportamiento de la web.' },
    { clave: 'logs', nombre: 'Logs', grupo: 'web', ruta: '/super-admin/logs', ocultable: true, descripcion: 'Actividad de la web, errores e incidencias.' },
    { clave: 'resenas', nombre: 'Reseñas Google', grupo: 'web', ruta: '/super-admin/resenas', ocultable: true, descripcion: 'Reseñas de Google y sus respuestas.' },
    { clave: 'ecommerce', nombre: 'Ecommerce', grupo: 'mas', ruta: '/super-admin/ecommerce', ocultable: true, descripcion: 'Ventas online.' },
    { clave: 'asistente_telefonico', nombre: 'Asistente Tel.', grupo: 'mas', ruta: '/super-admin/asistente-telefonico', ocultable: true, descripcion: 'Asistente telefónico de reservas.' },
    { clave: 'espacios', nombre: 'Espacios', grupo: 'mas', ruta: '/super-admin/espacios', ocultable: true, descripcion: 'Salas y espacios para eventos.' },
    { clave: 'bot_web', nombre: 'Bot Web', grupo: 'mas', ruta: '/super-admin/bot-web', ocultable: true, descripcion: 'Chat de la web: respuestas y conversaciones.' },
  ],
};

const CRISTALERIA_BV = {
  id: 'cristaleriabv',
  nombre: 'Cristalería BV',
  conMenu: false,
  grupos: [
    { id: 'dia', titulo: 'Día a día' },
    { id: 'compras', titulo: 'Compras' },
    { id: 'web', titulo: 'Web y clientes' },
    { id: 'marketing', titulo: 'Marketing' },
    { id: 'gestion', titulo: 'Equipo' },
    { id: 'ayuda', titulo: 'Ayuda y cuenta' },
  ],
  modulos: [
    { clave: 'dashboard', nombre: 'Dashboard', grupo: 'dia', ruta: '/dashboard', enMenu: true, desactivable: false, descripcion: 'Portada del panel: avisos y accesos rápidos.', motivo: 'Es la portada del panel: ahí se lleva a quien entra en un módulo desactivado.' },
    { clave: 'facturas', nombre: 'Facturas', grupo: 'compras', ruta: '/facturas', enMenu: true, desactivable: true, descripcion: 'Facturas de proveedores: se suben, se leen solas (OCR con IA) y se consultan compras, productos y precios.' },
    { clave: 'web', nombre: 'Web', grupo: 'web', ruta: '/web', enMenu: true, desactivable: true, descripcion: 'La web de la cristalería: fotos de cada tipo de trabajo, precios y opciones de la calculadora, textos e imágenes.' },
    { clave: 'presupuestos', nombre: 'Presupuestos', grupo: 'web', ruta: '/presupuestos', enMenu: true, desactivable: true, descripcion: 'Presupuestos con la calculadora de la web y sus tarifas, en PDF y por WhatsApp o correo, y las solicitudes que llegan de la web.' },
    { clave: 'trafico_web', nombre: 'Tráfico web', grupo: 'web', ruta: '/trafico-web', enMenu: true, desactivable: true, descripcion: 'Visitas de la web, tendencia y páginas más vistas, y lo que hacen los visitantes: calculadora, solicitudes de presupuesto, WhatsApp y teléfono.' },
    { clave: 'newsletter', nombre: 'Newsletter', grupo: 'marketing', ruta: '/newsletter', enMenu: true, desactivable: true, descripcion: 'Newsletter por correo: suscriptores con doble opt-in, creador con plantillas e IA, prueba, envío, estadísticas y bajas automáticas.' },
    { clave: 'rrss', nombre: 'RRSS', grupo: 'marketing', ruta: '/rrss', enMenu: true, desactivable: true, descripcion: 'Instagram y Facebook: publicar y programar fotos, carruseles, reels e historias, textos con IA, ideas y campañas, y métricas.' },
    { clave: 'usuarios', nombre: 'Usuarios', grupo: 'gestion', ruta: '/usuarios', enMenu: true, desactivable: true, descripcion: 'Consulta de usuarios y sus permisos.' },
    { clave: 'peticiones', nombre: 'Nueva petición', grupo: 'ayuda', ruta: '/peticiones', enMenu: true, desactivable: true, descripcion: 'Reportar errores, pedir mejoras o preguntar dudas, y ver cómo van (tú las ves en Tickets).' },
    { clave: 'ayuda', nombre: 'Ayuda', grupo: 'ayuda', ruta: '/ayuda', enMenu: true, desactivable: false, descripcion: 'Centro de ayuda con guías y vídeos de cada sección.', motivo: 'Es la página de respaldo: ahí va quien no puede ver ninguna otra.' },
    { clave: 'avisos', nombre: 'Avisos', grupo: 'ayuda', ruta: '/avisos', enMenu: false, desactivable: false, descripcion: 'Historial de los avisos de la campana: tickets urgentes, avisos del sistema y de los modelos de IA.', motivo: 'La campana del menú lleva aquí: sin esta página no se podría ver el historial.' },
    { clave: 'mi_cuenta', nombre: 'Mi cuenta', grupo: 'ayuda', ruta: null, enMenu: false, desactivable: false, descripcion: 'Datos de cada usuario, sus permisos y el cambio de contraseña (pie del menú).', motivo: 'Cada usuario necesita poder cambiar su contraseña.' },
  ],
  gruposSuperAdmin: [],
  superAdmin: [],
};

export const CATALOGOS = { casatomas: CASA_TOMAS, cristaleriabv: CRISTALERIA_BV };

const normalizar = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Qué admin es: por el nombre o el prefijo del .env del cliente (CASATOMAS__…, CRISTALERIABV__…) y, si no, por sus módulos propios (Reservas y Cheques son de
// Casa Tomás; Presupuestos y Web, de Cristalería). Sin pista, null: se enseñan solo las filas de la tabla.
export function catalogoDe(cliente, filas = []) {
  const nombre = `${normalizar(cliente?.nombre)} ${normalizar(cliente?.prefijo)}`;
  if (/tomas/.test(nombre)) return CASA_TOMAS;
  if (/cristaler/.test(nombre)) return CRISTALERIA_BV;
  const claves = new Set(filas.map((f) => f.section_key));
  if (claves.has('reservas') || claves.has('cheques') || claves.has('tienda')) return CASA_TOMAS;
  if (claves.has('presupuestos') || claves.has('web')) return CRISTALERIA_BV;
  return null;
}

// Igual que `valorInterruptor` de los admins: su fila; sin fila, la del módulo del que hereda; y si no, activado.
export function valorInterruptor(catalogo, clave, filas) {
  const vistos = new Set();
  let actual = clave;
  while (actual && !vistos.has(actual)) {
    vistos.add(actual);
    const fila = filas.find((f) => f.section_key === actual);
    if (fila) return fila.enabled;
    actual = catalogo?.modulos.find((m) => m.clave === actual)?.heredaDe;
  }
  return true;
}

const fechaDe = (filas, clave) => filas.find((f) => f.section_key === clave)?.updated_at || null;

// Lo que pinta la sección: cada módulo con sus interruptores y su valor de ahora.
export function montarControl(cliente, filas) {
  const catalogo = catalogoDe(cliente, filas);
  const conocidas = new Set();
  const modulos = (catalogo?.modulos || []).map((m) => {
    conocidas.add(m.clave);
    const interruptores = [];
    if (m.desactivable) interruptores.push({ tipo: 'equipo', clave: m.clave, activo: valorInterruptor(catalogo, m.clave, filas), editado: fechaDe(filas, m.clave) });
    if (catalogo.conMenu && m.enMenu) {
      const clave = `${PREFIJO_MENU}${m.clave}`;
      conocidas.add(clave);
      interruptores.push({ tipo: 'menu', clave, activo: valorInterruptor(null, clave, filas), editado: fechaDe(filas, clave) });
    }
    return { clave: m.clave, nombre: m.nombre, grupo: m.grupo, descripcion: m.descripcion, ruta: m.ruta, motivo: m.desactivable ? null : m.motivo || null, interruptores };
  });
  const superAdmin = (catalogo?.superAdmin || []).map((m) => {
    const clave = `${PREFIJO_MENU}${m.clave}`;
    conocidas.add(clave);
    return {
      clave: m.clave, nombre: m.nombre, grupo: m.grupo, descripcion: m.descripcion, ruta: m.ruta,
      motivo: m.ocultable ? null : m.motivo || null,
      interruptores: m.ocultable ? [{ tipo: 'menu', clave, activo: valorInterruptor(null, clave, filas), editado: fechaDe(filas, clave) }] : [],
    };
  });
  // «Dar al equipo» (equipo:<clave>) no está preparado en ningún módulo: no se enseña ni se toca.
  const otros = filas
    .filter((f) => !conocidas.has(f.section_key) && !f.section_key.startsWith(PREFIJO_EQUIPO))
    .map((f) => ({ clave: f.section_key, nombre: f.label || f.section_key, activo: f.enabled, editado: f.updated_at || null }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const desactivables = modulos.filter((m) => m.interruptores.some((i) => i.tipo === 'equipo'));
  return {
    catalogo: catalogo ? { id: catalogo.id, nombre: catalogo.nombre, conMenu: catalogo.conMenu, grupos: catalogo.grupos, gruposSuperAdmin: catalogo.gruposSuperAdmin } : null,
    modulos,
    superAdmin,
    otros,
    cuenta: {
      activos: desactivables.filter((m) => m.interruptores.find((i) => i.tipo === 'equipo').activo).length,
      desactivables: desactivables.length,
      ocultosMenu: [...modulos, ...superAdmin].flatMap((m) => m.interruptores).filter((i) => i.tipo === 'menu' && !i.activo).length,
    },
    ultimoCambio: filas.map((f) => f.updated_at).filter(Boolean).sort().pop() || null,
  };
}

const leerFilas = (db) => db.rest('admin_feature_toggles?select=section_key,label,enabled,updated_at&order=label.asc');

export async function controlPanel(db, cliente) {
  return montarControl(cliente, await leerFilas(db));
}

// Encender o apagar un interruptor. `clave` es la de la tabla: `reservas`, `superadmin:logs`…
// Solo se dejan tocar los interruptores que también deja tocar el Control del Panel del cliente.
export async function cambiarModulo(db, cliente, { clave, activo } = {}) {
  if (typeof activo !== 'boolean') throw new ErrorPeticion('Falta si se enciende o se apaga.');
  const k = String(clave ?? '');
  if (!/^[a-z0-9_:]{1,80}$/.test(k)) throw new ErrorPeticion('Falta el módulo.');
  const filas = await leerFilas(db);
  const catalogo = catalogoDe(cliente, filas);
  const ahora = new Date().toISOString();
  let etiqueta;
  const cambios = [];

  if (k.startsWith(PREFIJO_MENU)) {
    const base = k.slice(PREFIJO_MENU.length);
    const deAdmin = catalogo?.modulos.find((m) => m.clave === base && m.enMenu);
    const deSuper = catalogo?.superAdmin.find((m) => m.clave === base);
    if (!catalogo?.conMenu || (!deAdmin && !deSuper)) throw new ErrorPeticion('Ese módulo no tiene interruptor de menú en este admin.');
    if (deSuper && !deSuper.ocultable) throw new ErrorPeticion(`«${deSuper.nombre}» no se puede quitar del menú: ${deSuper.motivo}`);
    etiqueta = `${(deAdmin || deSuper).nombre} · menú del super admin`;
  } else if (k.startsWith(PREFIJO_EQUIPO)) {
    throw new ErrorPeticion('«Dar al equipo» aún no está preparado en ningún módulo.');
  } else {
    const modulo = catalogo?.modulos.find((m) => m.clave === k);
    if (modulo && !modulo.desactivable) throw new ErrorPeticion(`«${modulo.nombre}» no se puede apagar: ${modulo.motivo}`);
    const fila = filas.find((f) => f.section_key === k);
    if (!modulo && !fila) throw new ErrorPeticion('Ese módulo no existe en este admin.');
    etiqueta = modulo?.nombre || fila.label || k;
    // Como en el admin: los que heredan de este y aún no tienen fila guardan su valor de ahora, para no cambiar con él.
    for (const h of catalogo?.modulos.filter((m) => m.heredaDe === k && !filas.some((f) => f.section_key === m.clave)) || []) {
      cambios.push({ section_key: h.clave, label: h.nombre, enabled: valorInterruptor(catalogo, h.clave, filas), updated_at: null });
    }
  }
  cambios.unshift({ section_key: k, label: etiqueta, enabled: activo, updated_at: ahora });
  await db.rest('admin_feature_toggles?on_conflict=section_key', {
    method: 'POST',
    body: cambios.map((c) => ({ ...c, updated_by: null })),
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  return montarControl(cliente, [...filas.filter((f) => !cambios.some((c) => c.section_key === f.section_key)), ...cambios]);
}
