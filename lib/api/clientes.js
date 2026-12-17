// Pestaña «Clientes»: la gestión común de los admins de cliente desde OficiosOsIA.
//   GET                          → lista de clientes con su resumen (usuarios, tickets, incidencias…).
//   GET ?id=…&vista=usuarios     → una sección de un cliente: usuarios, tickets, auditoria, trafico, logs, control.
//   GET ?id=…&vista=informe&mes= → el informe de un mes (AAAA-MM).
//   PUT                          → crear o editar un cliente (la clave se guarda cifrada).
//   POST {id, accion, …}         → acciones sobre su base: «ticket» (cambiar estado), «bloqueo» y
//                                  «modulo» (encender o apagar un módulo de su panel: {clave, activo}).
//   DELETE {id}                  → quitar el cliente del panel (no toca su base de datos).
import { cifradoListo } from '../cifrado.js';
import {
  abrirCliente, auditoria, bloquearUsuario, borrarCliente, cambiarTicket, ErrorCliente, guardarCliente,
  informe, leerClientes, logs, resumen, tickets, trafico, usuarios,
} from '../clientes.js';
import { leerProyectos } from '../datos.js';
import { cambiarModulo, controlPanel } from '../modulos-paneles.js';
import { ErrorPeticion, json, leerJson, rutaPanel } from '../http.js';

// Cada sección recibe la base del cliente y su ficha (Control paneles la usa para saber qué admin es).
const VISTAS = { usuarios, tickets, auditoria, trafico, logs, control: controlPanel };

// Un fallo de la base del cliente no tumba la pestaña: sale como aviso en su tarjeta o sección.
const textoError = (error) => {
  if (error instanceof ErrorCliente) {
    if (error.estado === 401 || error.estado === 403) return 'Su base de datos ya no acepta la clave guardada. Pégala de nuevo en «Editar».';
    return `Su base de datos respondió: ${error.message}`;
  }
  if (error instanceof ErrorPeticion) return error.message;
  throw error;
};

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
      const datos = await leer(db, cliente);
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
    const { cliente, db } = await abrirCliente(cuerpo.id);
    try {
      if (cuerpo.accion === 'modulo') return json({ control: await cambiarModulo(db, cliente, cuerpo) });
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
