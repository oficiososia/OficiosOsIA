// Pestaña «Clientes»: la gestión común de los admins de cliente desde OficiosOsIA.
//   GET                          → lista de clientes con su resumen (usuarios, tickets, incidencias…).
//   GET ?vista=tickets            → bandeja: los tickets de todos los clientes juntos.
//   GET ?id=…&vista=usuarios     → una sección de un cliente: usuarios, tickets, auditoria, trafico, logs.
//   GET ?id=…&vista=informe&mes= → el informe de un mes (AAAA-MM).
//   PUT                          → crear o editar un cliente (la clave se guarda cifrada).
//   POST {id, accion, …}         → acciones sobre su base: «ticket» (cambiar estado) y «bloqueo».
//   DELETE {id}                  → quitar el cliente del panel (no toca su base de datos).
import { cifradoListo } from '../cifrado.js';
import {
  abrirCliente, auditoria, bloquearUsuario, borrarCliente, cambiarTicket, ErrorCliente, guardarCliente,
  informe, leerClientes, logs, resumen, tickets, trafico, usuarios,
} from '../clientes.js';
import { leerProyectos } from '../datos.js';
import { ErrorPeticion, json, leerJson, rutaPanel } from '../http.js';

const VISTAS = { usuarios, tickets, auditoria, trafico, logs };

// Un fallo de la base del cliente no tumba la pestaña: sale como aviso en su tarjeta o sección.
const textoError = (error) => {
  if (error instanceof ErrorCliente) {
    if (error.estado === 401 || error.estado === 403) return 'Su base de datos ya no acepta la clave guardada. Pégala de nuevo en «Editar».';
    return `Su base de datos respondió: ${error.message}`;
  }
  if (error instanceof ErrorPeticion) return error.message;
  throw error;
};

// Los tickets de cada cliente se leen de su base; si uno falla, sale su aviso y los demás siguen.
const ORDEN_ESTADO = { nueva: 0, en_analisis: 1, aceptada: 2, hecha: 3, descartada: 4 };
async function bandejaTickets() {
  const clientes = await leerClientes();
  const leidos = await Promise.all(clientes.map(async (c) => {
    try {
      const { db } = await abrirCliente(c.id);
      return { cliente: c, tickets: await tickets(db) };
    } catch (error) {
      return { cliente: c, error: textoError(error) };
    }
  }));
  const lista = leidos.flatMap(({ cliente, tickets: t }) => (t || []).map((x) => ({ ...x, cliente_id: cliente.id, cliente_nombre: cliente.nombre })))
    .sort((a, b) => (ORDEN_ESTADO[a.estado] ?? 9) - (ORDEN_ESTADO[b.estado] ?? 9) || String(b.created_at).localeCompare(String(a.created_at)));
  return {
    tickets: lista,
    avisos: leidos.filter((l) => l.error).map((l) => `${l.cliente.nombre}: ${l.error}`),
    sinModulo: leidos.filter((l) => !l.error && l.tickets === null).map((l) => l.cliente.nombre),
  };
}

async function conResumen(cliente) {
  try {
    const { db } = await abrirCliente(cliente.id);
    return { ...cliente, resumen: await resumen(db) };
  } catch (error) {
    return { ...cliente, resumen: null, error: textoError(error) };
  }
}

export default rutaPanel({
  async GET(request) {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    // Bandeja de tickets: los de todos los clientes juntos, para atenderlos desde OficiosOsIA.
    if (!id && url.searchParams.get('vista') === 'tickets') return json(await bandejaTickets());
    if (!id) {
      const avisos = [];
      if (!cifradoListo()) avisos.push('Falta CONEXIONES_SECRETO en Vercel: hasta que esté, no se pueden dar de alta clientes.');
      const [clientes, proyectos] = await Promise.all([leerClientes(), leerProyectos().catch(() => [])]);
      return json({
        avisos,
        guardable: cifradoListo(),
        proyectos: (proyectos || []).filter((p) => p.id).map((p) => ({ id: p.id, nombre: p.nombre })),
        clientes: await Promise.all(clientes.map(conResumen)),
      });
    }
    const vista = url.searchParams.get('vista') || 'usuarios';
    const { cliente, db } = await abrirCliente(id);
    try {
      if (vista === 'informe') return json({ cliente, informe: await informe(db, url.searchParams.get('mes')) });
      const leer = VISTAS[vista];
      if (!leer) throw new ErrorPeticion('Sección desconocida.');
      const datos = await leer(db);
      return json({ cliente, vista, datos, sinModulo: datos === null });
    } catch (error) {
      return json({ error: textoError(error) }, 502);
    }
  },

  async PUT(request, { usuario }) {
    const cliente = await guardarCliente(await leerJson(request), usuario);
    return json({ cliente: await conResumen(cliente) });
  },

  async POST(request) {
    const cuerpo = await leerJson(request);
    const { db } = await abrirCliente(cuerpo.id);
    try {
      if (cuerpo.accion === 'ticket') return json({ ticket: await cambiarTicket(db, cuerpo) });
      if (cuerpo.accion === 'bloqueo') return json({ usuario: await bloquearUsuario(db, cuerpo) });
      throw new ErrorPeticion('Acción desconocida.');
    } catch (error) {
      return json({ error: textoError(error) }, error instanceof ErrorPeticion ? error.estado : 502);
    }
  },

  async DELETE(request) {
    const { id } = await leerJson(request);
    return json({ borrado: await borrarCliente(id) });
  },
});
