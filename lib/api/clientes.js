// Apartados «Clientes» y «Paneles»: la gestión común de los admins de cliente desde OficiosOsIA.
// El panel no guarda clientes ni claves: la lista y las credenciales salen del .env del portátil,
// y el navegador manda en cada petición las del cliente con el que se trabaja.
//   GET                                            → las oficinas del panel (para enlazar cada cliente con la suya).
//   POST {accion: 'resumen', credenciales}         → cifras de la tarjeta (usuarios, tickets, incidencias…).
//   POST {accion: 'usuarios'|'tickets'|'auditoria'|'trafico'|'logs', credenciales} → una sección.
//   POST {accion: 'informe', credenciales, mes}    → el informe de un mes (AAAA-MM).
//   POST {accion: 'ticket', credenciales, ticketId, estado, motivo}
//   POST {accion: 'bloqueo', credenciales, usuarioId, bloquear}
//   POST {accion: 'auditoria', credenciales, desde, hasta, tipo, tabla, actor, texto, pagina} → su auditoría, filtrada y paginada.
//   POST {accion: 'previaDeshacer', credenciales, eventoId}            → qué pasará si se deshace ese cambio (no toca nada).
//   POST {accion: 'deshacer', credenciales, eventoId, contrasena}      → lo deshace (con la contraseña del panel).
import { deshacer, listarAuditoria, previaDeshacer } from '../auditoria.js';
import {
  abrirCliente, bloquearUsuario, cambiarTicket, ErrorCliente, informe, logs, resumen, tickets, trafico, usuarios,
} from '../clientes.js';
import { leerProyectos } from '../datos.js';
import { ErrorPeticion, json, leerJson, rutaPanel } from '../http.js';
import { ErrorServicio } from '../superadmin.js';

const VISTAS = { usuarios, tickets, trafico, logs };

// Cada acción: async (db, cuerpo, sesion) => JSON. `sesion.usuario` es quien está en el panel.
const ACCIONES = {
  resumen: async (db) => ({ resumen: await resumen(db) }),
  informe: async (db, c) => ({ informe: await informe(db, c.mes) }),
  ticket: async (db, c) => ({ ticket: await cambiarTicket(db, c) }),
  bloqueo: async (db, c) => ({ usuario: await bloquearUsuario(db, c) }),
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
