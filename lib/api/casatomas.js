// Apartado «Casa Tomás»: sus módulos propios (Ecommerce, Asistente telefónico, Espacios y Bot web)
// gestionados desde OficiosOsIA, que antes estaban en el Super Admin de su panel. Como en Clientes,
// el navegador manda en cada petición las credenciales de Casa Tomás de tu .env y aquí se abre su
// base con su clave secreta. Todo es POST {accion, credenciales, …}.
import * as ct from '../casatomas.js';
import { abrirCliente, ErrorCliente } from '../clientes.js';
import { ErrorPeticion, json, leerJson, rutaPanel } from '../http.js';
import { ErrorServicio } from '../superadmin.js';

const ACCIONES = {
  // Ecommerce
  ecommerce: async (db) => ({ resumen: await ct.ecommerceResumen(db) }),
  pedidos: async (db, c) => ({ pedidos: await ct.pedidos(db, c) }),
  pedido: async (db, c) => ({ pedido: await ct.pedido(db, c) }),
  pedidoEstado: async (db, c) => ({ pedido: await ct.cambiarEstadoPedido(db, c) }),
  pedidoSeguimiento: async (db, c) => ({ pedido: await ct.guardarSeguimientoPedido(db, c) }),
  productos: async (db, c) => ({ productos: await ct.productos(db, c) }),
  producto: async (db, c) => ({ producto: await ct.guardarProducto(db, c) }),
  borrarProducto: async (db, c) => ({ borrado: await ct.borrarProducto(db, c) }),
  stock: async (db, c, usuario) => ({ stock: await ct.moverStock(db, c, usuario) }),
  movimientos: async (db) => ({ movimientos: await ct.movimientosStock(db) }),
  // Asistente telefónico
  asistente: async (db, c) => ({ asistente: await ct.asistente(db, c) }),
  llamada: async (db, c) => ({ llamada: await ct.llamada(db, c) }),
  modo: async (db, c) => ({ modo: await ct.cambiarModo(db, c) }),
  horario: async (db, c) => ({ guardado: await ct.guardarHorario(db, c) }),
  respuestas: async (db, c) => ({ guardado: await ct.guardarRespuestas(db, c) }),
  datosTelefono: async (db, c) => ({ guardado: await ct.guardarDatosTelefono(db, c.datos) }),
  // Espacios
  espacios: async (db) => ct.espacios(db),
  espacio: async (db, c) => ({ id: await ct.guardarEspacio(db, c) }),
  borrarEspacio: async (db, c) => ({ borrado: await ct.borrarEspacio(db, c) }),
  // Bot web
  botWeb: async (db) => ({ bot: await ct.botWeb(db) }),
  textosBot: async (db, c) => ({ guardado: await ct.guardarTextosBot(db, c) }),
  proteccionBot: async (db, c) => ({ proteccion: await ct.guardarProteccionBot(db, c) }),
};

// Un fallo de su base no es un fallo del panel: se enseña tal cual, con una pista de qué revisar.
function textoError(error) {
  if (error instanceof ErrorCliente) {
    if (error.estado === 401 || error.estado === 403) return 'Su base de datos no acepta la clave. Revisa SUPABASE_ACCESS_TOKEN de Casa Tomás en tu .env.';
    if (error.estado === 404 || /does not exist|Could not find/i.test(error.message)) return `A su base de datos le falta algo de este módulo: ${error.message}`;
    return `Su base de datos respondió: ${error.message}`;
  }
  if (error instanceof ErrorServicio) return `${error.message} Revisa SUPABASE_URL y SUPABASE_ACCESS_TOKEN de Casa Tomás en tu .env.`;
  return null;
}

export default rutaPanel({
  async POST(request, sesion) {
    const cuerpo = await leerJson(request);
    const accion = Object.hasOwn(ACCIONES, cuerpo?.accion) ? ACCIONES[cuerpo.accion] : null;
    if (!accion) throw new ErrorPeticion('Acción desconocida.');
    try {
      const { db } = await abrirCliente(cuerpo.credenciales);
      return json(await accion(db, cuerpo, sesion?.usuario || ''));
    } catch (error) {
      const texto = textoError(error);
      if (texto) return json({ error: texto }, 502);
      throw error;
    }
  },
});
