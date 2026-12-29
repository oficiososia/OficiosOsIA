// Una sola función de Vercel para toda la API (/api/<ruta>): el plan gratuito de Vercel admite
// como mucho 12 funciones por despliegue. Cada ruta vive en lib/api/<ruta>.js, como antes en api/.
import apis from '../lib/api/apis.js';
import asignar from '../lib/api/asignar.js';
import becarios from '../lib/api/becarios.js';
import casatomas from '../lib/api/casatomas.js';
import chat from '../lib/api/chat.js';
import clientes from '../lib/api/clientes.js';
import comentarios from '../lib/api/comentarios.js';
import conexiones from '../lib/api/conexiones.js';
import credenciales from '../lib/api/credenciales.js';
import equipos from '../lib/api/equipos.js';
import espacio from '../lib/api/espacio.js';
import gastos from '../lib/api/gastos.js';
import lanzar from '../lib/api/lanzar.js';
import login from '../lib/api/login.js';
import logout from '../lib/api/logout.js';
import migrar from '../lib/api/migrar.js';
import oficina from '../lib/api/oficina.js';
import peticiones from '../lib/api/peticiones.js';
import proyectos from '../lib/api/proyectos.js';
import superadmin from '../lib/api/superadmin.js';
import tablero from '../lib/api/tablero.js';
import tareas from '../lib/api/tareas.js';

export const RUTAS = {
  apis, asignar, becarios, casatomas, chat, clientes, comentarios, conexiones, credenciales, equipos, espacio, gastos, lanzar,
  login, logout, migrar, oficina, peticiones, proyectos, superadmin, tablero, tareas,
};

export default {
  async fetch(request) {
    const nombre = new URL(request.url).pathname.replace(/^\/api\//, '').replace(/\/+$/, '');
    const ruta = Object.hasOwn(RUTAS, nombre) ? RUTAS[nombre] : null;
    if (!ruta) return Response.json({ error: 'No encontrado.' }, { status: 404 });
    return ruta.fetch(request);
  },
};
