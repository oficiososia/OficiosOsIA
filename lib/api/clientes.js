// Apartados «Clientes» y «Paneles»: la gestión común de los admins de cliente desde OficiosOsIA.
// El panel no guarda clientes ni claves: la lista y las credenciales salen del .env del portátil,
// y el navegador manda en cada petición las del cliente con el que se trabaja.
//   GET                                            → las oficinas del panel (para enlazar cada cliente con la suya).
//   POST {accion: 'resumen', credenciales}         → cifras de la tarjeta (usuarios, tickets, incidencias…).
//   POST {accion: 'portada', credenciales}         → la columna de un cliente en la portada de Clientes (lib/portada-cliente.js).
//   POST {accion: 'tickets'|'trafico'|'logs', credenciales} → una sección.
//   POST {accion: 'informe', credenciales, mes}    → el informe de un mes (AAAA-MM).
//   POST {accion: 'ticket', credenciales, ticketId, estado, motivo}
//   POST {accion: 'control', credenciales, nombre, prefijo}          → los módulos de su panel (Paneles → Control paneles).
//   POST {accion: 'modulo', credenciales, nombre, prefijo, clave, activo} → encender o apagar uno.
//   Paneles › Usuarios (lib/paneles-usuarios.js), todas con {credenciales, cliente: {prefijo, nombre}}:
//   POST {accion: 'usuarios.leer'}                                   → perfil, usuarios, roles preconfigurados y actor.
//   POST {accion: 'usuarios.crear', usuario, contrasena, tipo | presetId | permisos, seccionInicio, superAdmin}
//   POST {accion: 'usuarios.permisos', usuarioId, tipo | presetId | permisos, seccionInicio}
//   POST {accion: 'usuarios.contrasena', usuarioId, contrasena}
//   POST {accion: 'usuarios.bloqueo', usuarioId, bloquear}
//   POST {accion: 'usuarios.superadmin', usuarioId, activar}
//   POST {accion: 'usuarios.borrar', usuarioId}
//   POST {accion: 'usuarios.preset', id?, nombre, rol, permisos}  ·  {accion: 'usuarios.borrarPreset', id}
//   POST {accion: 'auditoria', credenciales, desde, hasta, tipo, tabla, actor, texto, pagina} → su auditoría, filtrada y paginada.
//   POST {accion: 'previaDeshacer', credenciales, eventoId}            → qué pasará si se deshace ese cambio (no toca nada).
//   POST {accion: 'deshacer', credenciales, eventoId, contrasena}      → lo deshace (con la contraseña del panel).
//   POST {accion: 'proxy', credenciales, metodo, ruta, consulta, cabeceras, cuerpo}
//        → una lectura de los informes de su Super Admin (lib/informes.js): { estado, cabeceras, cuerpo }.
//   POST {accion: 'gasto'|'gastoIa'|'recibos'|…, credenciales, …} → Control de gasto (lib/gasto-clientes.js).
//   POST {accion: 'trafico_…'|'logs_…', credenciales, …} → Tráfico web y Logs completos (lib/clientes-web.js).
//   POST {accion: 'resenas' | 'resena…' | 'resenas…', credenciales, …} → Reseñas de Google (lib/resenas.js).
import { deshacer, listarAuditoria, previaDeshacer } from '../auditoria.js';
import {
  abrirCliente, cambiarTicket, ErrorCliente, informe, logs, resumen, tickets, trafico,
} from '../clientes.js';
import { ACCIONES_WEB } from '../clientes-web.js';
import { leerProyectos } from '../datos.js';
import { cambiarModulo, controlPanel } from '../modulos-paneles.js';
import {
  borrarPreset, borrarUsuario, cambiarBloqueo, cambiarContrasena, cambiarPermisos, cambiarSuperAdmin, crearUsuario, guardarPreset, leerUsuarios,
} from '../paneles-usuarios.js';
import { portada } from '../portada-cliente.js';
import { proxyInforme } from '../informes.js';
import { ACCIONES_GASTO } from '../gasto-clientes.js';
import { ErrorPeticion, json, leerJson, rutaPanel } from '../http.js';
import { ACCIONES_RESENAS } from '../resenas.js';
import { ErrorServicio } from '../superadmin.js';

const VISTAS = { tickets, trafico, logs };

// Cada acción: async (db, cuerpo, sesion) => JSON. `sesion.usuario` es quien está en el panel.
const ACCIONES = {
  // Tráfico web y Logs completos (trafico_*, logs_*): lib/clientes-web.js.
  ...ACCIONES_WEB,
  resumen: async (db) => ({ resumen: await resumen(db) }),
  portada: async (db) => ({ portada: await portada(db) }),
  informe: async (db, c) => ({ informe: await informe(db, c.mes) }),
  ticket: async (db, c) => ({ ticket: await cambiarTicket(db, c) }),
  // El nombre y el prefijo del .env dicen qué admin es (Casa Tomás o Cristalería BV) y qué catálogo usar.
  control: async (db, c) => ({ control: await controlPanel(db, { nombre: c.nombre, prefijo: c.prefijo }) }),
  modulo: async (db, c) => ({ control: await cambiarModulo(db, { nombre: c.nombre, prefijo: c.prefijo }, c) }),
  // Paneles › Usuarios: cada una recibe además quién es el cliente (para saber cómo es su pantalla
  // de Usuarios), quién está en el panel y cómo abrir su base con las cabeceras de su auditoría.
  ...Object.fromEntries(Object.entries({
    'usuarios.leer': leerUsuarios,
    'usuarios.crear': crearUsuario,
    'usuarios.permisos': cambiarPermisos,
    'usuarios.contrasena': cambiarContrasena,
    'usuarios.bloqueo': cambiarBloqueo,
    'usuarios.superadmin': cambiarSuperAdmin,
    'usuarios.borrar': borrarUsuario,
    'usuarios.preset': guardarPreset,
    'usuarios.borrarPreset': borrarPreset,
  }).map(([nombre, hacer]) => [nombre, (db, c, sesion) => hacer(db, {
    cliente: { prefijo: String(c.cliente?.prefijo || ''), nombre: String(c.cliente?.nombre || ''), github_repo: String(c.credenciales?.GITHUB_REPO || '') },
    panel: sesion?.usuario || '',
    abrir: async (cabeceras) => (await abrirCliente(c.credenciales, { cabeceras })).db,
  }, c)])),
  proxy: async (_db, c) => proxyInforme(c.credenciales, c),
  // Control de gasto (servicios, costes, IA y recibos): lib/gasto-clientes.js.
  ...ACCIONES_GASTO,
  ...Object.fromEntries(Object.entries(VISTAS).map(([vista, leer]) => [vista, async (db) => {
    const datos = await leer(db);
    return { vista, datos, sinModulo: datos === null };
  }])),
  auditoria: async (db, c) => {
    const datos = await listarAuditoria(db, c);
    return { vista: 'auditoria', datos, sinModulo: datos === null };
  },
  // La sesión del panel hace falta para saber quién deshace y volver a pedirle su contraseña.
  previaDeshacer: (db, c, sesion) => previaDeshacer(db, c, sesion.usuario),
  deshacer: (db, c, sesion) => deshacer(db, c, sesion.usuario),
  ...ACCIONES_RESENAS,
};

// Un fallo de la base del cliente o de su cuenta de Supabase no es un fallo del panel: se enseña tal cual.
function textoError(error) {
  if (error instanceof ErrorCliente) {
    if (error.estado === 401 || error.estado === 403) return 'Su base de datos no acepta la clave. Revisa SUPABASE_ACCESS_TOKEN (o SUPABASE_SECRET_KEY) de este cliente en tu .env.';
    return `Su base de datos respondió: ${error.message}`;
  }
  if (error instanceof ErrorServicio) return `${error.message} Revisa SUPABASE_URL y SUPABASE_ACCESS_TOKEN de este cliente en tu .env.`;
  return null;
}

export default rutaPanel({
  async GET() {
    const proyectos = await leerProyectos().catch(() => []);
    return json({ proyectos: (proyectos || []).filter((p) => p.id).map((p) => ({ id: p.id, nombre: p.nombre })) });
  },

  async POST(request, sesion) {
    const cuerpo = await leerJson(request);
    const accion = Object.hasOwn(ACCIONES, cuerpo?.accion) ? ACCIONES[cuerpo.accion] : null;
    if (!accion) throw new ErrorPeticion('Acción desconocida.');
    try {
      const { db } = await abrirCliente(cuerpo.credenciales);
      return json(await accion(db, cuerpo, sesion));
    } catch (error) {
      const texto = textoError(error);
      if (texto) return json({ error: texto }, 502);
      throw error;
    }
  },
});
